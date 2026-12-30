"""Deleting a host's account and everything they hold about their guests."""
from django.contrib.auth.models import User
from django.db import transaction
from django.db.models import Q

from .models import AppleWalletDevice, AsoEbiOrder, Gift, Payment
from .stored_files import account_files, delete_when_committed


def has_password(user) -> bool:
    """False for hosts who only ever signed in with Google (their password is blank)."""
    return bool(user.password) and user.has_usable_password()


def _keep_payment_records(user) -> None:
    """Payments to us are business records, so they stay, attached to a blank
    account that says nothing about who paid."""
    payments = Payment.objects.filter(user=user)
    if not payments.exists():
        return
    placeholder = User(username=f'deleted-{user.pk}', is_active=False)
    placeholder.set_unusable_password()
    placeholder.save()
    payments.update(user=placeholder, event_name='')


@transaction.atomic
def delete_account(user) -> None:
    files = account_files(user)
    # These protect their event or celebration from deletion, so they go first.
    Gift.objects.filter(
        Q(gift_page__event__owner=user) | Q(gift_page__celebration__owner=user)
    ).delete()
    AsoEbiOrder.objects.filter(
        Q(aso_ebi__event__owner=user) | Q(aso_ebi__celebration__owner=user)
    ).delete()
    _keep_payment_records(user)
    user.delete()
    # Phones that held only this host's guests' passes.
    AppleWalletDevice.objects.filter(registrations__isnull=True).delete()
    delete_when_committed(files)
