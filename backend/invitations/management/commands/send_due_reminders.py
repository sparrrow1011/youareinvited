"""Queue RSVP reminders that are due. The scheduler service runs this every few minutes."""

from django.core.management.base import BaseCommand

from invitations.planner import send_expiry_reminders
from invitations.reminders import dispatch_due_reminders


class Command(BaseCommand):
    help = 'Queue RSVP reminders that are due to go out.'

    def handle(self, *args, **options):
        result = dispatch_due_reminders()
        if result['queued'] or result['missed']:
            self.stdout.write(f"Queued {result['queued']} reminder(s); skipped {result['missed']} missed.")
        planners = send_expiry_reminders()
        if planners:
            self.stdout.write(f"Reminded {planners} planner(s) that their plan ends soon.")
