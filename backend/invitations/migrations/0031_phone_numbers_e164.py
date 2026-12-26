"""Convert stored guest phone numbers to international format (+234…).

Numbers that can't be read are left as they are; sending skips them.
"""

from django.db import migrations


def to_e164(apps, schema_editor):
    from invitations.phones import try_normalize_phone

    Invitation = apps.get_model('invitations', 'Invitation')
    rows = Invitation.objects.exclude(phone_number__isnull=True).exclude(phone_number='')
    changed = []
    for invitation in rows.only('id', 'phone_number').iterator():
        normalized = try_normalize_phone(invitation.phone_number)
        if normalized and normalized != invitation.phone_number:
            invitation.phone_number = normalized
            changed.append(invitation)
        if len(changed) >= 500:
            Invitation.objects.bulk_update(changed, ['phone_number'])
            changed = []
    if changed:
        Invitation.objects.bulk_update(changed, ['phone_number'])


class Migration(migrations.Migration):
    dependencies = [
        ('invitations', '0030_event_members'),
    ]

    operations = [
        migrations.RunPython(to_e164, migrations.RunPython.noop),
    ]
