"""Queue RSVP reminders that are due. The scheduler service runs this every few minutes."""

from django.core.management.base import BaseCommand

from invitations.planner import send_expiry_reminders
from invitations.reminders import dispatch_due_reminders
from invitations.retention import erase_old_guest_details


class Command(BaseCommand):
    help = 'Queue RSVP reminders that are due to go out.'

    def handle(self, *args, **options):
        result = dispatch_due_reminders()
        if result['queued'] or result['missed']:
            self.stdout.write(f"Queued {result['queued']} reminder(s); skipped {result['missed']} missed.")
        planners = send_expiry_reminders()
        if planners:
            self.stdout.write(f"Reminded {planners} planner(s) that their plan ends soon.")
        erased = sum(erase_old_guest_details().values())  # does nothing unless switched on
        if erased:
            self.stdout.write(f"Erased guest details from {erased} old record(s).")
