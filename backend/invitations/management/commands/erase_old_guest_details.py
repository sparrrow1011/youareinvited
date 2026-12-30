"""Erase guests' details from events that ended long ago. The scheduler does this
too (see send_due_reminders); run it by hand with --dry-run to see the effect first."""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from invitations.retention import erase_old_guest_details


class Command(BaseCommand):
    help = 'Erase guest details from events older than GUEST_DATA_RETENTION_MONTHS.'

    def add_arguments(self, parser):
        parser.add_argument('--months', type=int, help='Use this instead of the setting.')
        parser.add_argument('--dry-run', action='store_true', help='Only count what would be erased.')

    def handle(self, *args, **options):
        months = options['months'] if options['months'] is not None else settings.GUEST_DATA_RETENTION_MONTHS
        if months < 1:
            raise CommandError('Set GUEST_DATA_RETENTION_MONTHS, or pass --months (1 or more).')
        counts = erase_old_guest_details(months, dry_run=options['dry_run'])
        verb = 'Would erase' if options['dry_run'] else 'Erased'
        summary = ', '.join(f'{count} {name.replace("_", " ")}' for name, count in counts.items())
        self.stdout.write(f'{verb} details older than {months} month(s): {summary}.')
