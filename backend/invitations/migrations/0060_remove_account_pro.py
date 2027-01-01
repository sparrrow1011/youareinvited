from django.db import migrations, models


def end_pro(apps, schema_editor):
    apps.get_model('invitations', 'UserProfile').objects.filter(plan='pro').update(plan='free')


class Migration(migrations.Migration):
    """Account-level Pro is gone: it was never sold and had no message limit.

    The column stays in the database for now, because the old version still
    reads it while a deploy is under way. Its default lets the new version add
    accounts without it. A later migration can drop it.
    """

    dependencies = [
        ('invitations', '0059_whatsapp_pricing'),
    ]

    operations = [
        migrations.AlterField(
            model_name='userprofile',
            name='plan',
            field=models.CharField(
                choices=[('free', 'Free'), ('pro', 'Pro')], db_default='free', default='free', max_length=10,
            ),
        ),
        migrations.RunPython(end_pro, migrations.RunPython.noop),
        migrations.SeparateDatabaseAndState(
            state_operations=[migrations.RemoveField(model_name='userprofile', name='plan')],
        ),
    ]
