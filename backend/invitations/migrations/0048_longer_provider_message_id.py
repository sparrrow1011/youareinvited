from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('invitations', '0047_order_celebration_guest'),
    ]

    operations = [
        migrations.AlterField(
            model_name='messagelog',
            name='provider_message_id',
            field=models.CharField(blank=True, db_index=True, default='', max_length=255),
        ),
    ]
