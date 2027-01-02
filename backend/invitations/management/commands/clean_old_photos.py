"""Take the hidden details (where it was taken, on which phone, when) out of
album photos stored before uploads were cleaned. New uploads are cleaned as
they arrive (see photo_details). Run with --dry-run first to count them."""

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand

from invitations.models import EventPhoto
from invitations.photo_details import UnreadablePhoto, without_details


class Command(BaseCommand):
    help = 'Remove hidden details (such as GPS location) from album photos already stored.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Only count the photos that still carry details.')

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        found = cleaned = failed = 0
        for photo in EventPhoto.objects.exclude(image='').iterator():
            try:
                with photo.image.open('rb') as source:
                    data = source.read()
                clean = without_details(data)
            except (OSError, UnreadablePhoto):
                failed += 1
                continue
            if clean == data:
                continue  # nothing hidden in it
            found += 1
            if dry_run:
                continue
            old_name = photo.image.name
            storage = photo.image.storage
            new_name = storage.save(old_name, ContentFile(clean))  # S3 writes over the old file
            if new_name != old_name:
                # update(), not save(): a photo deleted meanwhile must not come back.
                if EventPhoto.objects.filter(pk=photo.pk).update(image=new_name):
                    storage.delete(old_name)
                else:
                    storage.delete(new_name)
                    continue
            cleaned += 1
        if dry_run:
            self.stdout.write(f'{found} photo(s) still carry hidden details. {failed} could not be read.')
        else:
            self.stdout.write(f'Cleaned {cleaned} of {found} photo(s). {failed} could not be read.')
