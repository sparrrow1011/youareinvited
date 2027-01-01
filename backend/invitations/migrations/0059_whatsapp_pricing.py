from django.db import migrations
from django.db.models import Count

# Two ways to buy the same features: message guests from your own WhatsApp, or
# have the app message them. Prices and limits can be changed in the admin.
# The biggest plan of each kind sells 100 more guests, at the price set in 0057.
# The host messages those guests themselves.
PACK = 4_000_00
SELF, SENT = 'Send it yourself', 'We send it for you'
TIERS = [
    {'code': 'self-200', 'name': f'{SELF}, 200 guests', 'price_kobo': 9_000_00, 'guest_limit': 200, 'auto_send': False, 'sort_order': 10},
    {'code': 'self-500', 'name': f'{SELF}, 500 guests', 'price_kobo': 19_000_00, 'guest_limit': 500, 'auto_send': False, 'sort_order': 20},
    {'code': 'self-1000', 'name': f'{SELF}, 1,000 guests', 'price_kobo': 35_000_00, 'guest_limit': 1000, 'extra_pack_price_kobo': PACK, 'auto_send': False, 'sort_order': 30},
    {'code': 'send-100', 'name': f'{SENT}, 100 guests', 'price_kobo': 13_000_00, 'guest_limit': 100, 'auto_send': True, 'sort_order': 40},
    {'code': 'send-200', 'name': f'{SENT}, 200 guests', 'price_kobo': 24_000_00, 'guest_limit': 200, 'auto_send': True, 'sort_order': 50},
    {'code': 'send-500', 'name': f'{SENT}, 500 guests', 'price_kobo': 55_000_00, 'guest_limit': 500, 'auto_send': True, 'sort_order': 60},
    {'code': 'send-1000', 'name': f'{SENT}, 1,000 guests', 'price_kobo': 109_000_00, 'guest_limit': 1000, 'extra_pack_price_kobo': PACK, 'auto_send': True, 'sort_order': 70},
]
# Their prices don't cover WhatsApp's charges. Events already on one keep it.
OLD = ['celebration', 'grand', 'owambe']


def seed(apps, schema_editor):
    PlanTier = apps.get_model('invitations', 'PlanTier')
    for tier in TIERS:
        PlanTier.objects.get_or_create(code=tier['code'], defaults=tier)
    # Undoing this keeps plans that were sold but takes them off sale.
    PlanTier.objects.filter(code__in=[t['code'] for t in TIERS]).update(is_active=True)
    PlanTier.objects.filter(code__in=OLD).update(is_active=False)
    MessageLog = apps.get_model('invitations', 'MessageLog')
    MessageLog.objects.filter(reminder__isnull=False).update(is_reminder=True)
    count_sent(apps.get_model('invitations', 'Event'), MessageLog)


def count_sent(Event, MessageLog):
    """Guests messaged before plans had limits count too. Each counts once: hosts
    could message the same guest again then, and that mustn't use up a plan."""
    sent = MessageLog.objects.exclude(status='failed').exclude(fallback_sent=True).order_by()
    for is_reminder, field in ((False, 'auto_invites_used'), (True, 'auto_reminders_used')):
        rows = sent.filter(is_reminder=is_reminder).values_list('event_id').annotate(n=Count('invitation', distinct=True))
        for event_id, n in rows:
            Event.objects.filter(pk=event_id, **{f'{field}__lt': n}).update(**{field: n})


def unseed(apps, schema_editor):
    PlanTier = apps.get_model('invitations', 'PlanTier')
    PlanTier.objects.filter(code__in=OLD).update(is_active=True)
    new = PlanTier.objects.filter(code__in=[t['code'] for t in TIERS])
    new.update(is_active=False)
    new.filter(payments__isnull=True, events__isnull=True).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('invitations', '0058_message_allowance'),
    ]

    operations = [migrations.RunPython(seed, unseed)]
