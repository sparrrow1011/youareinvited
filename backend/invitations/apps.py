from django.apps import AppConfig


class InvitationsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'invitations'

    def ready(self):
        from . import wallet  # noqa: F401 - connects the wallet pass signals
