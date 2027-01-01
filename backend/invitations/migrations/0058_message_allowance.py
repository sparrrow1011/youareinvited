import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('invitations', '0057_guest_packs'),
    ]

    # The new columns keep their defaults in the database, because the old
    # version still writes to these tables while a deploy is under way.
    operations = [
        migrations.AddField(
            model_name='event',
            name='second_tier',
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to='invitations.plantier',
            ),
        ),
        migrations.AddField(
            model_name='plantier',
            name='auto_reminders',
            field=models.BooleanField(default=True, db_default=True, help_text="App sends one RSVP reminder to each guest who hasn't answered."),
        ),
        migrations.AlterField(
            model_name='plantier',
            name='auto_send',
            field=models.BooleanField(default=True, help_text='App sends the invitations itself, one per guest (up to the guest limit).'),
        ),
        migrations.AddField(
            model_name='event',
            name='auto_invites_used',
            field=models.PositiveIntegerField(default=0, db_default=0),
        ),
        migrations.AddField(
            model_name='event',
            name='auto_reminders_used',
            field=models.PositiveIntegerField(default=0, db_default=0),
        ),
        migrations.AddField(
            model_name='messagelog',
            name='is_reminder',
            field=models.BooleanField(default=False, db_default=False),
        ),
    ]
