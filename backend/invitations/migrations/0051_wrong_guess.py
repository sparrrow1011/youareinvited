from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('invitations', '0050_event_thank_you_message'),
    ]

    operations = [
        migrations.CreateModel(
            name='WrongGuess',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('key', models.CharField(max_length=64)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
            ],
            options={
                'indexes': [models.Index(fields=['key', 'created_at'], name='wrong_guess_key_time')],
            },
        ),
    ]
