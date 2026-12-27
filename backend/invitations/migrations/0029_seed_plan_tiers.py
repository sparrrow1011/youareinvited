from django.db import migrations

# Starting prices for the Nigeria launch; edit them in the Django admin.
TIERS = [
    {'code': 'celebration', 'name': 'Celebration', 'price_kobo': 15_000_00, 'guest_limit': 200, 'sort_order': 10},
    {'code': 'grand', 'name': 'Grand', 'price_kobo': 35_000_00, 'guest_limit': 500, 'sort_order': 20},
    {'code': 'owambe', 'name': 'Owambe', 'price_kobo': 60_000_00, 'guest_limit': None, 'sort_order': 30},
]


def seed(apps, schema_editor):
    PlanTier = apps.get_model('invitations', 'PlanTier')
    for tier in TIERS:
        PlanTier.objects.get_or_create(code=tier['code'], defaults=tier)


def unseed(apps, schema_editor):
    PlanTier = apps.get_model('invitations', 'PlanTier')
    PlanTier.objects.filter(code__in=[t['code'] for t in TIERS], payments__isnull=True, events__isnull=True).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('invitations', '0028_event_plans_and_payments'),
    ]

    operations = [
        migrations.RunPython(seed, unseed),
    ]
