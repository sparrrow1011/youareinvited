"""The meal menu: dishes the host offers, what guests chose, and counts for the caterer.

Event.meal_menu is a list of {id, name, description}. Invitation.meal_choices is
{dish id: how many}, for the whole party. Dish ids stay the same when a dish is
renamed; choices of a dish the host removed are ignored, so those people are
counted as still to choose.
"""

import csv
import uuid

from django.http import HttpResponse
from rest_framework import serializers
from rest_framework.response import Response

from .asoebi import _safe_cell

MAX_DISHES = 20


class DishSerializer(serializers.Serializer):
    id = serializers.CharField(max_length=32, required=False, allow_blank=True)
    name = serializers.CharField(max_length=80)
    description = serializers.CharField(max_length=160, required=False, allow_blank=True, default='')


def clean_menu(value, current: list | None) -> list | None:
    """Check a menu the host sent. A dish keeps its id only if it is already on this menu."""
    if value in (None, []):
        return None
    if not isinstance(value, list):
        raise serializers.ValidationError('Send a list of dishes.')
    if len(value) > MAX_DISHES:
        raise serializers.ValidationError(f'A menu can have up to {MAX_DISHES} dishes.')
    rows = DishSerializer(data=value, many=True)
    rows.is_valid(raise_exception=True)
    known = {dish['id'] for dish in current or []}
    menu, names = [], set()
    for row in rows.validated_data:
        if row['name'].casefold() in names:
            raise serializers.ValidationError(f'“{row["name"]}” is on the menu twice.')
        names.add(row['name'].casefold())
        dish_id = row.get('id')
        if dish_id not in known:
            dish_id = uuid.uuid4().hex[:12]
        known.discard(dish_id)
        menu.append({'id': dish_id, 'name': row['name'], 'description': row['description']})
    return menu


def choices_of(invitation, menu: list | None) -> dict:
    """What this party chose, without dishes that have left the menu."""
    saved = invitation.meal_choices or {}
    return {dish['id']: saved[dish['id']] for dish in menu or [] if saved.get(dish['id'])}


def check_choices(choices: dict, menu: list | None, guest_count: int) -> dict:
    """Check the dishes a guest who is coming sent."""
    chosen = {dish_id: count for dish_id, count in choices.items() if count}
    if set(chosen) - {dish['id'] for dish in menu or []}:
        raise serializers.ValidationError({
            'meal_choices': ['The host changed the menu. Please choose again.'], 'code': 'menu_changed',
        })
    if sum(chosen.values()) > guest_count:
        raise serializers.ValidationError({
            'meal_choices': [f'Choose up to {guest_count} {"meal" if guest_count == 1 else "meals"}, one for each person.'],
        })
    return chosen


def _coming(event):
    return event.invitations.filter(rsvp_responded_at__isnull=False, rsvp_attending=True).order_by('name', 'created_at')


def summary(event) -> dict:
    menu = event.meal_menu or []
    totals = {dish['id']: 0 for dish in menu}
    people = 0
    waiting, allergies = [], []
    for invitation in _coming(event):
        choices = choices_of(invitation, menu)
        for dish_id, count in choices.items():
            totals[dish_id] += count
        people += invitation.rsvp_guest_count
        missing = invitation.rsvp_guest_count - sum(choices.values())
        row = {'id': str(invitation.id), 'name': invitation.name, 'table': invitation.table_number}
        if missing > 0:
            # What they typed before there was a menu, so the host can still plan.
            waiting.append({**row, 'missing': missing, 'people': invitation.rsvp_guest_count,
                            'wrote': invitation.meal_preference})
        if invitation.allergies:
            allergies.append({**row, 'allergies': invitation.allergies})
    return {
        'dishes': [{**dish, 'count': totals[dish['id']]} for dish in menu],
        'people': people,
        'chosen': sum(totals.values()),
        'waiting': waiting,
        'allergies': allergies,
        'not_replied': event.invitations.filter(rsvp_responded_at__isnull=True).count(),
    }


def summary_response(event) -> Response:
    return Response(summary(event))


def export_response(event) -> HttpResponse:
    """One row per invitation with a column per dish, and the totals at the bottom."""
    menu = event.meal_menu or []
    response = HttpResponse(content_type='text/csv; charset=utf-8')
    response['Content-Disposition'] = 'attachment; filename="meals.csv"'
    response.write('\ufeff')  # so Excel reads names like Ṣadé correctly
    writer = csv.writer(response)
    writer.writerow(['Name', 'Table', 'People', *(_safe_cell(dish['name']) for dish in menu), 'Not chosen yet'])
    totals = [0] * (len(menu) + 2)
    for invitation in _coming(event):
        choices = choices_of(invitation, menu)
        counts = [choices.get(dish['id'], 0) for dish in menu]
        missing = max(invitation.rsvp_guest_count - sum(counts), 0)
        numbers = [invitation.rsvp_guest_count, *counts, missing]
        totals = [a + b for a, b in zip(totals, numbers)]
        writer.writerow([_safe_cell(invitation.name), _safe_cell(invitation.table_number), *numbers])
    writer.writerow(['Total', '', *totals])
    return response
