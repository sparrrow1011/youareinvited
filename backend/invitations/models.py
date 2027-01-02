from django.db import models
from django.db.models import F
from django.db.models.functions import Lower
import uuid
import logging
import qrcode
from io import BytesIO
from django.conf import settings
from django.core.files import File
from django.utils.text import slugify
from django.utils import timezone

from .occasions import Occasion
from PIL import Image, ImageDraw
from django.contrib.auth.models import User
from django.db.models.signals import post_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)


def user_brand_logo_path(instance, filename):
    ext = filename.rsplit('.', 1)[-1] if '.' in filename else 'png'
    username = instance.user.username.split('@', 1)[0] if instance.user.username else str(instance.user_id)
    return f"{slugify(username) or instance.user_id}/profile/brand-logo.{ext}"


def _safe_username(user):
    """Return a slugified, filesystem-safe version of the username."""
    raw = user.username.split('@', 1)[0] if user.username else str(user.pk)
    return slugify(raw) or str(user.pk)


def event_template_path(instance, filename):
    ext = filename.rsplit('.', 1)[-1] if '.' in filename else 'jpg'
    return f"{_safe_username(instance.owner)}/{slugify(instance.name)}/template/background.{ext}"


def event_theme_hero_path(instance, filename):
    ext = filename.rsplit('.', 1)[-1] if '.' in filename else 'jpg'
    return f"{_safe_username(instance.owner)}/{slugify(instance.name)}/theme/hero/hero.{ext}"


def event_theme_secondary_path(instance, filename):
    ext = filename.rsplit('.', 1)[-1] if '.' in filename else 'jpg'
    return f"{_safe_username(instance.owner)}/{slugify(instance.name)}/theme/secondary/secondary.{ext}"


def invitation_qr_path(instance, filename):
    owner = instance.event.owner
    return f"{_safe_username(owner)}/{slugify(instance.event.name)}/qr/{instance.id}.png"


def invitation_einvite_path(instance, filename):
    owner = instance.event.owner
    return f"{_safe_username(owner)}/{slugify(instance.event.name)}/invites/{instance.id}.png"


def event_photo_upload_path(instance, filename):
    ext = filename.rsplit('.', 1)[-1] if '.' in filename else 'jpg'
    owner = instance.event.owner
    return f"{_safe_username(owner)}/{slugify(instance.event.name)}/photos/{instance.id}.{ext}"


def event_photo_screen_path(instance, filename):
    return f"{_safe_username(instance.event.owner)}/{slugify(instance.event.name)}/photos/screen/{instance.id}.jpg"


class UserProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile')
    brand_name = models.CharField(max_length=120, blank=True, default='')
    brand_logo = models.ImageField(upload_to=user_brand_logo_path, blank=True, null=True)
    show_branding_on_event_surfaces = models.BooleanField(default=False)
    watermark_override = models.BooleanField(default=False)
    email_verified = models.BooleanField(default=True)
    default_whatsapp_message_template = models.CharField(max_length=5000, blank=True, default='')
    # Where on a guest's invitation they tapped to sign up, and which wording
    # they saw (see signups.py). Blank for everyone else.
    signup_source = models.CharField(max_length=32, blank=True, default='')
    signup_wording = models.CharField(max_length=8, blank=True, default='')
    signup_event = models.ForeignKey(
        'Event', on_delete=models.SET_NULL, null=True, blank=True, related_name='signups',
        help_text='The event whose guest page this host signed up from.',
    )
    # Hosts bring hosts (see referrals.py): their own link's code, and whose link they came through.
    referral_code = models.CharField(max_length=16, unique=True, null=True, blank=True)
    referred_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='referred_hosts')
    # When they agreed to the Terms and Privacy Policy (shown at signup).
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    # Planner plan (roadmap 2.6): paid passes, each adding days to planner_until.
    planner_plan = models.ForeignKey(
        'PlannerPlan', null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    planner_until = models.DateTimeField(null=True, blank=True)
    planner_reminded_at = models.DateTimeField(null=True, blank=True)
    # Guests bought on top of the planner plan's monthly allowance; they count
    # only in the month they were bought for (planner_extra_month, its first day).
    planner_extra_guests = models.PositiveIntegerField(default=0)
    planner_extra_month = models.DateField(null=True, blank=True)
    # Bumped by "sign out everywhere" and password changes; tokens carry it as `sv`.
    session_version = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.user.email

    def has_brand_identity(self):
        return bool(self.brand_name.strip() or self.brand_logo)

    def uses_event_branding(self):
        return self.show_branding_on_event_surfaces and self.has_brand_identity()

    def planner_active(self) -> bool:
        return bool(self.planner_until and self.planner_until > timezone.now())


@receiver(post_save, sender=User)
def create_user_profile(sender, instance, created, **kwargs):
    if created:
        UserProfile.objects.get_or_create(user=instance)


KNOWN_EVENT_FEATURES: dict[str, str] = {
    'gallery': 'Event Photo Gallery',
    # Add future event features here:
    # 'live_stream': 'Live Stream Embed',
    # 'custom_rsvp_questions': 'Custom RSVP Questions',
}


# Guests allowed on an event with no paid plan. Events that already had more
# guests keep them; they just can't add more until they upgrade.
FREE_GUEST_LIMIT = 50


class PlanTier(models.Model):
    """
    A paid plan an organizer buys for one event. Prices and limits are
    edited in the Django admin. Free events have no tier (see FREE_GUEST_LIMIT).
    """
    code = models.SlugField(max_length=32, unique=True)
    name = models.CharField(max_length=60)
    price_kobo = models.PositiveIntegerField(help_text='Price in kobo (₦1 = 100 kobo).')
    guest_limit = models.PositiveIntegerField(
        null=True, blank=True, help_text='Leave empty for unlimited guests.',
    )
    removes_watermark = models.BooleanField(default=True)
    auto_send = models.BooleanField(
        default=True, help_text='App sends the invitations itself, one per guest (up to the guest limit).',
    )
    auto_reminders = models.BooleanField(
        default=True, db_default=True, help_text="App sends one RSVP reminder to each guest who hasn't answered.",
    )
    gallery = models.BooleanField(default=True, help_text='Guest photo gallery.')
    extra_pack_price_kobo = models.PositiveIntegerField(
        null=True, blank=True,
        help_text='Price in kobo of 100 more guests on top of the guest limit. Leave empty to not sell them.',
    )
    is_active = models.BooleanField(default=True, help_text='Inactive tiers cannot be bought.')
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['sort_order', 'price_kobo']

    def __str__(self):
        return f"{self.name} (₦{self.price_kobo // 100:,})"


class Celebration(models.Model):
    """Several events that belong together, e.g. a wedding's trad, church and reception.

    It keeps one guest list (CelebrationGuest) and one team (CelebrationMember)
    for all its events. Each event still has its own invitations, plan and gate.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name='celebrations')
    name = models.CharField(max_length=200)
    description = models.CharField(max_length=500, blank=True, default='')
    # The host confirmed once that they may share their guests' details (NDPA);
    # it covers every event in the celebration.
    guest_consent_at = models.DateTimeField(null=True, blank=True)
    guest_consent_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    # The event whose theme dresses the guest's one page (B3). Blank = the
    # first event with a theme.
    look_event = models.ForeignKey(
        'Event', null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return self.name


class CelebrationGuest(models.Model):
    """One person on a celebration's guest list. Their id is their link (/c/<id>)
    and their QR code, which every gate in the celebration accepts. Each event
    they're ticked for has an Invitation pointing back here."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    celebration = models.ForeignKey(Celebration, on_delete=models.CASCADE, related_name='guests')
    name = models.CharField(max_length=200)
    phone_number = models.CharField(max_length=20, blank=True, default='')
    party_size = models.PositiveSmallIntegerField(default=1)
    details_removed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name', 'created_at']

    def __str__(self):
        return f"{self.name} ({self.celebration.name})"


class Event(models.Model):
    class GuestAppTemplate(models.TextChoices):
        CLASSIC = 'classic', 'Classic'
        SPOTLIGHT = 'spotlight', 'Spotlight'

    class WishesMode(models.TextChoices):
        OFF = 'off', 'Off'
        OPEN = 'open', 'Wishes show at once'
        REVIEW = 'review', 'Hosts check each wish first'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name='events')
    name = models.CharField(max_length=200)
    date = models.DateField()
    start_time = models.TimeField(null=True, blank=True)
    description = models.CharField(max_length=500, blank=True, default='')
    venue_name = models.CharField(max_length=200, blank=True, default='')
    venue_address = models.CharField(max_length=500, blank=True, default='')
    google_maps_url = models.URLField(max_length=1000, blank=True, default='')
    parking_info = models.CharField(max_length=500, blank=True, default='')
    hotel_info = models.CharField(max_length=500, blank=True, default='')
    travel_note = models.CharField(max_length=500, blank=True, default='')
    # What guests should wear to this event, e.g. "Aso-ebi: gold and green" (B3).
    dress_code = models.CharField(max_length=300, blank=True, default='')
    background_image = models.ImageField(
        upload_to=event_template_path, blank=True, null=True
    )
    theme_hero_image = models.ImageField(
        upload_to=event_theme_hero_path, blank=True, null=True
    )
    theme_secondary_image = models.ImageField(
        upload_to=event_theme_secondary_path, blank=True, null=True
    )
    qr_zone = models.JSONField(null=True, blank=True)
    name_zone = models.JSONField(null=True, blank=True)
    tag_zone = models.JSONField(null=True, blank=True)
    security_pin = models.CharField(max_length=128, null=True, blank=True)
    whatsapp_message_template = models.CharField(max_length=5000, blank=True, default='')
    theme = models.CharField(max_length=64, blank=True, default='')
    theme_data = models.JSONField(default=dict, blank=True)
    guest_app_template = models.CharField(
        max_length=32,
        choices=GuestAppTemplate.choices,
        default=GuestAppTemplate.CLASSIC,
    )
    features = models.JSONField(default=dict, blank=True)
    # Paid plan for this event; empty means free. Set only by a confirmed payment
    # (or by staff in the admin).
    plan_tier = models.ForeignKey(
        PlanTier, null=True, blank=True, on_delete=models.PROTECT, related_name='events',
    )
    # Guests bought on top of the tier's guest limit (see guest_packs.py).
    extra_guests = models.PositiveIntegerField(default=0)
    # Only when a host paid for two plans and neither includes the other, e.g. 500
    # guests they message themselves and 200 we message. The event gets both.
    second_tier = models.ForeignKey(
        PlanTier, null=True, blank=True, on_delete=models.PROTECT, related_name='+',
    )
    # Messages the app has sent for this event, counted against its plan (see
    # allowance.py). Kept here, not counted from MessageLog, because removing a
    # guest deletes their messages.
    auto_invites_used = models.PositiveIntegerField(default=0, db_default=0)
    auto_reminders_used = models.PositiveIntegerField(default=0, db_default=0)
    # Set once the default reminders were created, so deleting them sticks.
    reminders_set_up = models.BooleanField(default=False)
    # Shown on the guest page, e.g. #AdaTolu2027. Blank = not shown.
    hashtag = models.CharField(max_length=60, blank=True, default='')
    # The host's thank-you, shown on the guest page from the day after (B5).
    # Blank = a short default message.
    thank_you_message = models.TextField(max_length=1500, blank=True, default='')
    # Dishes guests choose from: [{id, name, description}] (see meals.py). Empty = guests type a meal.
    meal_menu = models.JSONField(null=True, blank=True)
    # The live photo wall on a screen at the venue (see photo_wall.py).
    photo_wall_on = models.BooleanField(default=False, db_default=False)
    photo_wall_review = models.BooleanField(
        default=False, db_default=False, help_text='A photo shows only after the hosts approve it.',
    )
    # The screen's secret link.
    photo_wall_key = models.CharField(max_length=48, blank=True, default='', db_default='', db_index=True)
    # The guestbook on the guest page (see wishes.py). Events made before it
    # existed have it off (the database default filled them in); new ones have it on.
    wishes_mode = models.CharField(
        max_length=10, choices=WishesMode.choices, default=WishesMode.OPEN, db_default=WishesMode.OFF,
    )
    # What kind of event (wedding, naming, remembrance…). Picks the starting
    # template and invite wording; blank for events made before it existed.
    occasion = models.CharField(max_length=20, choices=Occasion.choices, blank=True, default='')
    # Optional event home checklist steps the host chose to skip (see checklist.py).
    checklist_skipped = models.JSONField(default=list, blank=True)
    # NDPA: the host confirmed they may share their guests' details with us
    # (asked once per event, before the first guest is added).
    guest_consent_at = models.DateTimeField(null=True, blank=True)
    guest_consent_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    # Set when the event is part of a celebration (roadmap 2.1). Same owner.
    celebration = models.ForeignKey(
        Celebration, null=True, blank=True, on_delete=models.SET_NULL, related_name='events',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def save(self, *args, update_fields=None, **kwargs):
        # The counters change while messages go out. Saving an event that was
        # loaded earlier must not put the old numbers back.
        if update_fields is None and not self._state.adding and not kwargs.get('force_insert'):
            skip = {'auto_invites_used', 'auto_reminders_used', *self.get_deferred_fields()}
            update_fields = [
                f.name for f in self._meta.concrete_fields if not f.primary_key and f.attname not in skip
            ]
        super().save(*args, update_fields=update_fields, **kwargs)

    def __str__(self):
        return self.name

    def has_template(self):
        return bool(self.background_image)

    def has_feature(self, key: str) -> bool:
        """Return True if the named feature is enabled for this event."""
        return bool(self.features.get(key, False))

    @property
    def is_over(self) -> bool:
        """True from the day after the event, in Lagos time (most events run past midnight)."""
        from datetime import date, datetime
        from zoneinfo import ZoneInfo

        day = date.fromisoformat(self.date) if isinstance(self.date, str) else self.date
        return bool(day) and datetime.now(ZoneInfo('Africa/Lagos')).date() > day


class Invitation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        'Event',
        on_delete=models.CASCADE,
        related_name='invitations'
    )
    # The celebration guest this invitation belongs to, if the event is part of a celebration.
    celebration_guest = models.ForeignKey(
        CelebrationGuest, null=True, blank=True, on_delete=models.SET_NULL, related_name='invitations',
    )
    name = models.CharField(max_length=200)
    seat_number = models.CharField(max_length=50, blank=True, default='')
    tag = models.CharField(max_length=100, blank=True, default='')
    table_number = models.CharField(max_length=50, blank=True, default='')
    group_label = models.CharField(max_length=100, blank=True, default='')
    qr_code = models.ImageField(upload_to=invitation_qr_path, blank=True)
    e_invite_image = models.ImageField(upload_to=invitation_einvite_path, blank=True)
    view_count = models.PositiveIntegerField(default=0)
    first_viewed_at = models.DateTimeField(null=True, blank=True)
    last_viewed_at = models.DateTimeField(null=True, blank=True)
    whatsapp_share_count = models.PositiveIntegerField(default=0)
    link_share_count = models.PositiveIntegerField(default=0)
    checked_in = models.BooleanField(default=False)
    checked_in_at = models.DateTimeField(null=True, blank=True)
    rsvp_attending = models.BooleanField(default=False)
    rsvp_responded_at = models.DateTimeField(null=True, blank=True)
    rsvp_guest_count = models.PositiveSmallIntegerField(default=1)
    # How many people this invitation admits (host sets it). RSVPs and gate
    # arrivals are counted against it.
    party_size = models.PositiveSmallIntegerField(default=1)
    # People who have come through the gate so far: the sum of this
    # invitation's CheckIns. Can go above party_size (offline gates); that is flagged.
    arrived_count = models.PositiveSmallIntegerField(default=0)
    meal_preference = models.CharField(max_length=120, blank=True, default='')
    # {dish id: how many} from the event's menu, for the whole party.
    meal_choices = models.JSONField(null=True, blank=True)
    allergies = models.CharField(max_length=500, blank=True, default='')
    # Allergies are health data, so the guest agrees to share them (NDPA).
    allergies_consent_at = models.DateTimeField(null=True, blank=True)
    needs_parking = models.BooleanField(default=False)
    needs_hotel_info = models.BooleanField(default=False)
    rsvp_note = models.CharField(max_length=500, blank=True, default='')
    phone_number = models.CharField(max_length=20, blank=True, null=True)
    whatsapp_sent_at = models.DateTimeField(null=True, blank=True)
    sms_sent_at = models.DateTimeField(null=True, blank=True)
    # Set when the guest removed their details from their invitation page
    # (NDPA). Their phone number can't be added back after that.
    details_removed_at = models.DateTimeField(null=True, blank=True)
    images_generated = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['event', 'checked_in']),
            models.Index(fields=['event', 'rsvp_attending']),
            models.Index(fields=['event', 'rsvp_responded_at']),
            models.Index(fields=['event', 'first_viewed_at']),
            models.Index(fields=['event', 'checked_in_at']),
        ]

    def __str__(self):
        return f"{self.name} - Seat {self.seat_number}"

    def get_invitation_url(self):
        # A celebration guest gets their one page for every event, opened on this
        # event (B3). Old /invite/ links keep working.
        if self.celebration_guest_id:
            return f"{settings.FRONTEND_URL}/c/{self.celebration_guest_id}?e={self.event_id}"
        return f"{settings.FRONTEND_URL}/invite/{self.id}"

    def get_security_checkin_url(self):
        return f"{settings.FRONTEND_URL}/security/event/{self.event_id}/checkin?invitation={self.id}"

    def generate_qr_code(self):
        """Generate QR code for the invitation - points to security check-in"""
        qr = qrcode.QRCode(
            version=1,
            error_correction=qrcode.constants.ERROR_CORRECT_L,
            box_size=10,
            border=4,
        )
        qr.add_data(self.get_security_checkin_url())
        qr.make(fit=True)

        img = qr.make_image(fill_color="black", back_color="white")
        
        # Save to BytesIO
        buffer = BytesIO()
        img.save(buffer, format='PNG')
        buffer.seek(0)
        
        # Save to model
        filename = f'qr_{self.id}.png'
        self.qr_code.save(filename, File(buffer), save=False)
        buffer.close()

    def record_view(self):
        now = timezone.now()
        updates = {
            'view_count': F('view_count') + 1,
            'last_viewed_at': now,
        }
        if not self.first_viewed_at:
            updates['first_viewed_at'] = now

        type(self).objects.filter(pk=self.pk).update(**updates)
        self.refresh_from_db(fields=['view_count', 'first_viewed_at', 'last_viewed_at'])

    def record_share(self, channel: str):
        if channel not in {'whatsapp', 'link'}:
            raise ValueError('Unsupported share channel.')

        share_field = 'whatsapp_share_count' if channel == 'whatsapp' else 'link_share_count'
        type(self).objects.filter(pk=self.pk).update(**{share_field: F(share_field) + 1})
        self.refresh_from_db(fields=[share_field])

    def record_rsvp(
        self,
        attending: bool,
        guest_count: int = 1,
        meal_preference: str | None = None,
        allergies: str | None = None,
        needs_parking: bool | None = None,
        needs_hotel_info: bool | None = None,
        note: str | None = None,
        meal_choices: dict | None = None,
    ):
        """Save a reply. A detail left as None keeps what is saved.
        The caller checks the guest agreed to share any allergies."""
        details = {
            'meal_preference': meal_preference,
            'allergies': allergies,
            'needs_parking': needs_parking,
            'needs_hotel_info': needs_hotel_info,
            'rsvp_note': note,
        }
        details = {field: value for field, value in details.items() if value is not None}
        if meal_choices is not None:
            details['meal_choices'] = meal_choices or None
            if meal_choices:
                details['meal_preference'] = ''  # the dishes replace what they typed before
        elif attending and sum((self.meal_choices or {}).values()) > guest_count:
            details['meal_choices'] = None  # fewer people than meals: they choose again
        if allergies is not None:
            same = allergies == self.allergies
            details['allergies_consent_at'] = (
                ((self.allergies_consent_at if same else None) or timezone.now()) if allergies else None
            )
        type(self).objects.filter(pk=self.pk).update(
            rsvp_attending=attending,
            rsvp_responded_at=timezone.now(),
            rsvp_guest_count=guest_count,
            **details,
        )
        self.refresh_from_db(fields=[
            'rsvp_attending',
            'rsvp_responded_at',
            'rsvp_guest_count',
            'meal_preference',
            'meal_choices',
            'allergies',
            'allergies_consent_at',
            'needs_parking',
            'needs_hotel_info',
            'rsvp_note',
        ])

    def generate_e_invite(self, show_watermark: bool = True):
        """Generate the e-invite image: the host's artwork if uploaded, else the themed card."""
        from . import cards

        img = None
        if self.event_id and self.event.has_template():
            try:
                img = self._generate_from_template(show_watermark)
            except (FileNotFoundError, OSError) as exc:
                logger.warning(
                    'Falling back to the themed card for %s because template %s '
                    'could not be opened: %s',
                    self.id,
                    self.event.background_image.name,
                    exc,
                )
        if img is None:
            img = cards.share_image(cards.render_card(self, show_watermark=show_watermark))

        buffer = BytesIO()
        img.save(buffer, format='PNG')
        buffer.seek(0)
        filename = f'invite_{self.id}.png'
        self.e_invite_image.save(filename, File(buffer), save=False)
        buffer.close()

    @staticmethod
    def _open_storage_image(field_file) -> Image:
        """
        Read an image through Django's storage backend so both local files and
        remote backends like Cloudinary work without special URL handling.
        """
        field_file.open('rb')
        try:
            image = Image.open(field_file)
            image.load()
        finally:
            field_file.close()
        return image

    def _generate_from_template(self, show_watermark: bool) -> Image:
        """Composite guest data onto the organizer's uploaded background image."""
        bg = self._open_storage_image(self.event.background_image).convert('RGB')
        width, height = bg.size
        draw = ImageDraw.Draw(bg)

        from . import cards

        def load_font(size):
            # Bundled font: the server image has no system fonts.
            return cards.font('Manrope.ttf', size, 700)

        def zone_to_pixels(zone):
            x = int(zone['x_pct'] * width)
            y = int(zone['y_pct'] * height)
            w = int(zone['w_pct'] * width)
            h = int(zone['h_pct'] * height)
            return x, y, w, h

        def fit_text(text, max_w, max_h, scale=1.0):
            """Return (font, text_w, text_h) auto-sized to fill the zone box."""
            size = max(int(max_h * scale), 22)
            font = load_font(size)
            bbox = draw.textbbox((0, 0), text, font=font)
            text_w, text_h = bbox[2] - bbox[0], bbox[3] - bbox[1]
            if text_w > max_w or text_h > max_h:
                width_ratio = max_w / text_w if text_w else 1
                height_ratio = max_h / text_h if text_h else 1
                size = max(int(size * min(width_ratio, height_ratio) * 0.98), 8)
                font = load_font(size)
                bbox = draw.textbbox((0, 0), text, font=font)
                text_w, text_h = bbox[2] - bbox[0], bbox[3] - bbox[1]
            return font, text_w, text_h

        # Draw name — auto-sized to fill the zone box height
        nz = self.event.name_zone
        if nz:
            nx, ny, nw, nh = zone_to_pixels(nz)
            color = nz.get('color', '#ffffff')
            name = cards.printable(self.name)
            font, text_w, text_h = fit_text(name, nw, nh, scale=1.2)
            draw.text(
                (nx + (nw - text_w) // 2, ny + (nh - text_h) // 2),
                name, fill=color, font=font,
            )

        # Draw tag — auto-sized to fill the zone box height
        tz = self.event.tag_zone
        if tz and self.tag:
            tx, ty, tw, th = zone_to_pixels(tz)
            tag_color = tz.get('color', '#a8dadc')
            tag_text = cards.printable(f"Category: {self.tag}")
            tag_font, tag_text_w, tag_text_h = fit_text(tag_text, tw, th, scale=1.14)
            draw.text(
                (tx + (tw - tag_text_w) // 2, ty + (th - tag_text_h) // 2),
                tag_text, fill=tag_color, font=tag_font,
            )

        # Draw QR code — fetch from URL (Cloudinary storage has no .path property)
        qz = self.event.qr_zone
        if self.qr_code and qz:
            try:
                qx, qy, qw, qh = zone_to_pixels(qz)
                qr_img = self._open_storage_image(self.qr_code).convert('RGB')
                qr_img = qr_img.resize((qw, qh))
                bg.paste(qr_img, (qx, qy))
            except Exception as e:
                logger.error("Error placing QR code from template for invitation %s: %s", self.id, e)

        # Watermark
        if show_watermark:
            small_font = load_font(16)
            wm_text = "Made with bidden"
            wm_bbox = draw.textbbox((0, 0), wm_text, font=small_font)
            wm_w = wm_bbox[2] - wm_bbox[0]
            draw.text(
                ((width - wm_w) // 2, height - 30),
                wm_text, fill='#ffffff', font=small_font
            )

        return bg

    def save(self, *args, **kwargs):
        skip = getattr(self, '_skip_image_generation', False)

        if not self.qr_code and not skip:
            self.generate_qr_code()

        super().save(*args, **kwargs)

        if not self.e_invite_image and not skip:
            from .plans import shows_watermark  # avoids a circular import

            show_watermark = shows_watermark(self.event) if self.event_id else True
            self.generate_e_invite(show_watermark=show_watermark)
            super().save(update_fields=['e_invite_image'])

        # Mark images done if both fields are populated
        if self.qr_code and self.e_invite_image and not self.images_generated:
            type(self).objects.filter(pk=self.pk).update(images_generated=True)

    def delete(self, *args, **kwargs):
        """Delete invitation and clean up associated image files."""
        # Delete QR code file if it exists
        if self.qr_code:
            try:
                self.qr_code.delete(save=False)
            except Exception as e:
                logger.warning(f'Failed to delete QR code for invitation {self.id}: {e}')

        # Delete e-invite image file if it exists
        if self.e_invite_image:
            try:
                self.e_invite_image.delete(save=False)
            except Exception as e:
                logger.warning(f'Failed to delete e-invite image for invitation {self.id}: {e}')

        # Call parent delete
        super().delete(*args, **kwargs)


class EventPhoto(models.Model):
    class WallState(models.TextChoices):
        AUTO = '', 'Not checked'
        SHOWN = 'shown', 'Shown by a host'
        HIDDEN = 'hidden', 'Hidden by a host'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        Event, on_delete=models.CASCADE, related_name='photos'
    )
    uploaded_by = models.ForeignKey(
        Invitation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='uploaded_photos',
    )
    image = models.ImageField(upload_to=event_photo_upload_path)
    # A smaller copy for the photo wall, made when the wall is on.
    screen_image = models.ImageField(upload_to=event_photo_screen_path, blank=True, default='', db_default='')
    wall_state = models.CharField(
        max_length=8, choices=WallState.choices, blank=True, default=WallState.AUTO, db_default='',
    )
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-uploaded_at']

    def __str__(self):
        return f"Photo {self.id} for {self.event.name}"


class Wish(models.Model):
    """A guest's message in the event's guestbook (see wishes.py)."""

    class State(models.TextChoices):
        NEW = 'new', 'New'
        SHOWN = 'shown', 'Shown by a host'
        HIDDEN = 'hidden', 'Hidden by a host'

    MAX_LENGTH = 600

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='wishes')
    # One each. Kept if the host later takes the guest off the list.
    invitation = models.OneToOneField(
        Invitation, null=True, blank=True, on_delete=models.SET_NULL, related_name='wish',
    )
    name = models.CharField(max_length=200)
    message = models.TextField(max_length=MAX_LENGTH)
    state = models.CharField(max_length=10, choices=State.choices, default=State.NEW)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']
        verbose_name_plural = 'wishes'
        indexes = [models.Index(fields=['event', '-created_at'], name='wish_event_newest')]

    @property
    def signed_by(self) -> str:
        """The name on the invitation now, so a corrected spelling shows here too."""
        return self.invitation.name if self.invitation else self.name

    def __str__(self):
        return f"Wish from {self.name} for {self.event.name}"


class EventScheduleItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        Event, on_delete=models.CASCADE, related_name='schedule_items'
    )
    time = models.TimeField()
    title = models.CharField(max_length=160)
    description = models.CharField(max_length=500, blank=True, default='')
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['sort_order', 'time', 'created_at']
        indexes = [
            models.Index(fields=['event', 'sort_order']),
            models.Index(fields=['event', 'time']),
        ]

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.event.name} - {self.time} - {self.title}"


class EventGiftLink(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        Event, on_delete=models.CASCADE, related_name='gift_links'
    )
    title = models.CharField(max_length=120)
    url = models.URLField(max_length=1000)
    description = models.CharField(max_length=240, blank=True, default='')
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['sort_order', 'created_at']
        indexes = [
            models.Index(fields=['event', 'is_active', 'sort_order']),
        ]

    def __str__(self):
        return f"{self.event.name} - {self.title}"


class Payment(models.Model):
    """One Paystack checkout: an event upgrade to a plan tier, or a planner pass."""

    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        SUCCESS = 'success', 'Paid'
        FAILED = 'failed', 'Failed'

    class Kind(models.TextChoices):
        EVENT_PLAN = 'event_plan', 'Event plan'
        PLANNER_PASS = 'planner_pass', 'Planner plan'
        GUEST_PACK = 'guest_pack', 'Extra guests'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='payments')
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.EVENT_PLAN)
    # Kept when an event is deleted so the purchase record survives.
    event = models.ForeignKey(Event, null=True, on_delete=models.SET_NULL, related_name='payments')
    event_name = models.CharField(max_length=200, blank=True, default='', help_text='Event name at time of purchase.')
    tier = models.ForeignKey(PlanTier, null=True, blank=True, on_delete=models.PROTECT, related_name='payments')
    planner_plan = models.ForeignKey(
        'PlannerPlan', null=True, blank=True, on_delete=models.PROTECT, related_name='payments',
    )
    # Tier the event was on when checkout started; the amount is the difference.
    previous_tier = models.ForeignKey(
        PlanTier, null=True, blank=True, on_delete=models.PROTECT, related_name='+',
    )
    # Extra guests bought (kind GUEST_PACK): for `event`, or for the planner's month when no event.
    guests = models.PositiveIntegerField(default=0)
    amount_kobo = models.PositiveIntegerField(help_text='What was charged, after any referral credit.')
    credit_kobo = models.PositiveIntegerField(default=0, help_text='Referral credit taken off the price.')
    authorization_url = models.URLField(
        max_length=500, blank=True, default='', help_text="Paystack's payment page, reopened when a checkout with credit is retried.",
    )
    currency = models.CharField(max_length=3, default='NGN')
    reference = models.CharField(max_length=64, unique=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    channel = models.CharField(max_length=32, blank=True, default='')
    paystack_transaction_id = models.CharField(max_length=32, blank=True, default='')
    failure_reason = models.CharField(max_length=255, blank=True, default='')
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['user', 'status'])]

    def __str__(self):
        return f"{self.reference} {self.status} ₦{self.amount_kobo // 100:,}"

    @property
    def label(self) -> str:
        if self.kind == self.Kind.PLANNER_PASS:
            return self.planner_plan.name if self.planner_plan_id else 'Planner plan'
        if self.kind == self.Kind.GUEST_PACK:
            return f'{self.guests:,} extra guests'
        return self.tier.name if self.tier_id else 'Event plan'


INVITE_LINK_DAYS = 7


class EventRole(models.TextChoices):
    """What a person can do on an event. The owner is Event.owner, not a member row."""

    OWNER = 'owner', 'Owner'
    CO_HOST = 'co_host', 'Co-host'
    PLANNER = 'planner', 'Planner'
    USHER = 'usher', 'Usher'


# Roles that can be given to someone else through an invite link.
MEMBER_ROLES = [EventRole.CO_HOST, EventRole.PLANNER, EventRole.USHER]
MEMBER_ROLE_CHOICES = [(role.value, role.label) for role in MEMBER_ROLES]


class EventMember(models.Model):
    """A person other than the owner who helps run an event."""

    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='members')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='event_memberships')
    role = models.CharField(max_length=16, choices=MEMBER_ROLE_CHOICES)
    added_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
        constraints = [
            models.UniqueConstraint(fields=['event', 'user'], name='unique_event_member'),
        ]

    def __str__(self):
        return f"{self.user} - {self.get_role_display()} of {self.event.name}"


class CelebrationMember(models.Model):
    """A person who helps run every event in a celebration."""

    celebration = models.ForeignKey(Celebration, on_delete=models.CASCADE, related_name='members')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='celebration_memberships')
    role = models.CharField(max_length=16, choices=MEMBER_ROLE_CHOICES)
    added_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
        constraints = [
            models.UniqueConstraint(fields=['celebration', 'user'], name='unique_celebration_member'),
        ]

    def __str__(self):
        return f"{self.user} - {self.get_role_display()} of {self.celebration.name}"


def _invite_token():
    import secrets

    return secrets.token_urlsafe(24)


def _invite_expiry():
    return timezone.now() + timezone.timedelta(days=INVITE_LINK_DAYS)


class EventInvite(models.Model):
    """A single-use link that adds whoever opens it to an event (or a whole
    celebration) with a role. Exactly one of event and celebration is set."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        Event, null=True, blank=True, on_delete=models.CASCADE, related_name='member_invites',
    )
    celebration = models.ForeignKey(
        Celebration, null=True, blank=True, on_delete=models.CASCADE, related_name='member_invites',
    )
    token = models.CharField(max_length=64, unique=True, default=_invite_token, editable=False)
    role = models.CharField(max_length=16, choices=MEMBER_ROLE_CHOICES)
    # Who the owner meant it for, so they can tell links apart ("Aunty Bisi").
    label = models.CharField(max_length=100, blank=True, default='')
    created_by = models.ForeignKey(User, on_delete=models.CASCADE, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(default=_invite_expiry)
    accepted_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    accepted_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(
                check=(
                    models.Q(event__isnull=False, celebration__isnull=True)
                    | models.Q(event__isnull=True, celebration__isnull=False)
                ),
                name='invite_for_event_or_celebration',
            ),
        ]

    @property
    def target(self):
        return self.event if self.event_id else self.celebration

    def __str__(self):
        return f"{self.get_role_display()} invite for {self.target.name}"

    @property
    def status(self) -> str:
        if self.accepted_at:
            return 'accepted'
        if self.revoked_at:
            return 'revoked'
        if self.expires_at <= timezone.now():
            return 'expired'
        return 'pending'


class MessageLog(models.Model):
    """One WhatsApp or SMS message sent to a guest, and what happened to it.

    The provider's first answer only means "accepted"; delivery reports from
    the provider's webhook update the status later. A WhatsApp message that
    fails can trigger an SMS (fallback_text holds that SMS).
    """

    class Channel(models.TextChoices):
        WHATSAPP = 'whatsapp', 'WhatsApp'
        SMS = 'sms', 'SMS'

    class Status(models.TextChoices):
        SENT = 'sent', 'Sent'
        DELIVERED = 'delivered', 'Delivered'
        FAILED = 'failed', 'Failed'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='messages')
    invitation = models.ForeignKey(Invitation, on_delete=models.CASCADE, related_name='messages')
    channel = models.CharField(max_length=10, choices=Channel.choices)
    provider = models.CharField(max_length=20)
    to = models.CharField(max_length=20)
    # Meta's ids (wamid.…) have no documented length.
    provider_message_id = models.CharField(max_length=255, blank=True, default='', db_index=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.SENT)
    error = models.CharField(max_length=255, blank=True, default='')
    # The reminder this message was sent for (None for invitations).
    reminder = models.ForeignKey(
        'Reminder', null=True, blank=True, on_delete=models.SET_NULL, related_name='messages',
    )
    # Stays true if the Reminder row is deleted later.
    is_reminder = models.BooleanField(default=False, db_default=False)
    # SMS to send if this WhatsApp message fails; cleared once used.
    fallback_text = models.TextField(blank=True, default='')
    fallback_sent = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['event', 'channel', 'status'])]

    def __str__(self):
        return f"{self.get_channel_display()} to {self.to}: {self.status}"


MAX_PARTY_SIZE = 50
MAX_GATES_PER_EVENT = 10

REMINDER_TIMEZONE = 'Africa/Lagos'
# Waiting to go out at once. Each guest gets one reminder however many are set.
MAX_REMINDERS_PER_EVENT = 1
# (days before the event, local time) for the reminder every paid event starts
# with: the first of these that is still ahead.
DEFAULT_REMINDERS = [(3, '10:00'), (2, '10:00'), (1, '10:00')]


class Reminder(models.Model):
    """A reminder to guests who haven't RSVP'd, sent N days before the event.

    Stored relative to the event date, so moving the event moves its reminders.
    """

    class Status(models.TextChoices):
        SCHEDULED = 'scheduled', 'Scheduled'
        SENDING = 'sending', 'Sending'
        SENT = 'sent', 'Sent'
        SKIPPED = 'skipped', 'Skipped'

    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='reminders')
    days_before = models.PositiveSmallIntegerField()
    send_time = models.TimeField(help_text='Local time in Lagos.')
    enabled = models.BooleanField(default=True)
    # 'whatsapp', 'sms' or 'whatsapp_sms' (see messaging.SEND_CHANNELS).
    channel = models.CharField(max_length=16, default='whatsapp_sms')
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.SCHEDULED)
    skip_reason = models.CharField(max_length=120, blank=True, default='')
    sent_at = models.DateTimeField(null=True, blank=True)
    recipient_count = models.PositiveIntegerField(default=0)
    sent_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-days_before', 'send_time']
        constraints = [
            models.UniqueConstraint(fields=['event', 'days_before', 'send_time'], name='unique_reminder_time'),
        ]

    def __str__(self):
        return f"{self.event.name}: {self.days_before} days before at {self.send_time:%H:%M}"

    @property
    def send_at(self):
        """When it goes out, as an aware datetime (Lagos time on the right day)."""
        from datetime import datetime, timedelta
        from zoneinfo import ZoneInfo

        event_date = self.event.date
        if isinstance(event_date, str):  # unsaved/unrefreshed instances
            from datetime import date

            event_date = date.fromisoformat(event_date)
        day = event_date - timedelta(days=self.days_before)
        return datetime.combine(day, self.send_time, tzinfo=ZoneInfo(REMINDER_TIMEZONE))


class Gate(models.Model):
    """An entrance at the venue (Main gate, VIP, Back gate). Events with no
    gates have one unnamed gate. More than one needs a paid plan."""

    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='gates')
    name = models.CharField(max_length=60)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']
        constraints = [
            models.UniqueConstraint(fields=['event', 'name'], name='unique_gate_name'),
        ]

    def __str__(self):
        return f"{self.event.name}: {self.name}"


class CheckIn(models.Model):
    """People from one invitation coming through a gate. Ushers' devices
    create these offline and sync them later; client_id makes syncing the
    same one twice harmless."""

    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='check_ins')
    invitation = models.ForeignKey(Invitation, on_delete=models.CASCADE, related_name='check_ins')
    gate = models.ForeignKey(Gate, on_delete=models.SET_NULL, null=True, blank=True, related_name='check_ins')
    # Kept so history still reads right after a gate is renamed or deleted.
    gate_name = models.CharField(max_length=60, blank=True, default='')
    count = models.PositiveSmallIntegerField(default=1)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    usher_name = models.CharField(max_length=80, blank=True, default='')
    client_id = models.UUIDField(unique=True, default=uuid.uuid4)
    # When the usher tapped check in (the device's clock), and when it reached us.
    scanned_at = models.DateTimeField()
    synced_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-scanned_at']
        indexes = [models.Index(fields=['event', 'gate'])]

    def __str__(self):
        return f"{self.invitation.name}: {self.count} at {self.gate_name or 'the gate'}"


# ── Aso-ebi (roadmap 2.2) ─────────────────────────────────────


def aso_ebi_option_image_path(instance, filename):
    ext = filename.rsplit('.', 1)[-1].lower() if '.' in filename else 'jpg'
    owner = instance.aso_ebi.owner
    return f"{_safe_username(owner)}/aso-ebi/{instance.aso_ebi_id}/{instance.id}.{ext}"


class PayoutAccount(models.Model):
    """The bank account a host is paid into when guests pay in the app.
    Paystack checks the account name and holds it as a subaccount, so money
    for the host goes straight to their bank (bidden never holds it)."""

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='payout_account')
    bank_code = models.CharField(max_length=16)
    bank_name = models.CharField(max_length=100)
    account_number = models.CharField(max_length=10)
    account_name = models.CharField(max_length=150, help_text='Name Paystack returned for this account.')
    subaccount_code = models.CharField(max_length=40, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.account_name} · {self.bank_name} ····{self.account_number[-4:]}"

    @property
    def is_ready(self) -> bool:
        return bool(self.subaccount_code)


class AsoEbi(models.Model):
    """Coordinated fabric for a celebration or a single event. A celebration
    can have several (for example one per family)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)  # public link
    celebration = models.ForeignKey(
        Celebration, null=True, blank=True, on_delete=models.CASCADE, related_name='aso_ebis',
    )
    event = models.ForeignKey(Event, null=True, blank=True, on_delete=models.CASCADE, related_name='aso_ebis')
    title = models.CharField(max_length=120, default='Aso-ebi')
    description = models.TextField(blank=True, default='')
    order_deadline = models.DateField(null=True, blank=True)
    collection_note = models.CharField(
        max_length=300, blank=True, default='', help_text='Where and when buyers collect their fabric.',
    )
    # Shown to buyers who pay by bank transfer.
    bank_name = models.CharField(max_length=100, blank=True, default='')
    account_number = models.CharField(max_length=10, blank=True, default='')
    account_name = models.CharField(max_length=150, blank=True, default='')
    is_open = models.BooleanField(default=True, help_text='Closed aso-ebi takes no new orders.')
    online_payments = models.BooleanField(default=False, help_text='Buyers can pay in the app (Paystack).')
    created_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['created_at']
        constraints = [
            models.CheckConstraint(
                check=(
                    models.Q(celebration__isnull=False, event__isnull=True)
                    | models.Q(celebration__isnull=True, event__isnull=False)
                ),
                name='aso_ebi_for_celebration_or_event',
            ),
        ]

    def __str__(self):
        return f"{self.title} · {self.target.name}"

    @property
    def target(self):
        return self.celebration or self.event

    @property
    def owner(self):
        return self.target.owner


class AsoEbiOption(models.Model):
    """Something buyers can order, e.g. "Fabric, 6 yards" or "Gele"."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    aso_ebi = models.ForeignKey(AsoEbi, on_delete=models.CASCADE, related_name='options')
    name = models.CharField(max_length=100)
    colour = models.CharField(max_length=60, blank=True, default='')
    description = models.CharField(max_length=300, blank=True, default='')
    price_kobo = models.PositiveIntegerField(help_text='Price in kobo (₦1 = 100 kobo).')
    quantity_available = models.PositiveIntegerField(
        null=True, blank=True, help_text='Leave empty for no limit.',
    )
    image = models.ImageField(upload_to=aso_ebi_option_image_path, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['sort_order', 'created_at']

    def __str__(self):
        return f"{self.name} ({self.aso_ebi.title})"


class AsoEbiOrder(models.Model):
    """One buyer's order. The id is the buyer's private link to it."""

    class Status(models.TextChoices):
        PENDING = 'pending', 'Waiting for payment'
        PAID = 'paid', 'Paid'
        CANCELLED = 'cancelled', 'Cancelled'

    class Method(models.TextChoices):
        TRANSFER = 'transfer', 'Bank transfer'
        CASH = 'cash', 'Cash'
        ONLINE = 'online', 'Paid in the app'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    aso_ebi = models.ForeignKey(AsoEbi, on_delete=models.PROTECT, related_name='orders')
    # Who ordered, when they came from their own celebration page.
    celebration_guest = models.ForeignKey(
        CelebrationGuest, null=True, blank=True, on_delete=models.SET_NULL, related_name='aso_ebi_orders',
    )
    # Who ordered, when they came from their own invitation link.
    invitation = models.ForeignKey(
        Invitation, null=True, blank=True, on_delete=models.SET_NULL, related_name='aso_ebi_orders',
    )
    buyer_name = models.CharField(max_length=120)
    buyer_phone = models.CharField(max_length=20, blank=True, default='')
    buyer_email = models.EmailField(blank=True, default='')
    note = models.CharField(max_length=300, blank=True, default='', help_text='Sizes, who it is for, etc.')
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    payment_method = models.CharField(max_length=12, choices=Method.choices, blank=True, default='')
    subtotal_kobo = models.PositiveIntegerField()
    # Added on top for in-app payments only; the host receives the subtotal.
    fee_kobo = models.PositiveIntegerField(default=0)
    # The buyer said they sent a bank transfer; the host still confirms it.
    transfer_claimed_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    marked_paid_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    collected_at = models.DateTimeField(null=True, blank=True)
    paystack_reference = models.CharField(max_length=64, unique=True, null=True, blank=True)
    paystack_transaction_id = models.CharField(max_length=32, blank=True, default='')
    channel = models.CharField(max_length=32, blank=True, default='')
    added_by_host = models.BooleanField(default=False)
    # The buyer agreed to share their details with the host (NDPA).
    consent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['aso_ebi', 'status'])]

    def __str__(self):
        return f"{self.buyer_name} · {self.aso_ebi.title} · {self.get_status_display()}"

    @property
    def total_kobo(self) -> int:
        return self.subtotal_kobo + self.fee_kobo


class AsoEbiOrderItem(models.Model):
    order = models.ForeignKey(AsoEbiOrder, on_delete=models.CASCADE, related_name='items')
    option = models.ForeignKey(AsoEbiOption, on_delete=models.PROTECT, related_name='order_items')
    # Copied when ordering, so later price or name changes don't alter the order.
    option_name = models.CharField(max_length=100)
    unit_price_kobo = models.PositiveIntegerField()
    quantity = models.PositiveSmallIntegerField(default=1)

    class Meta:
        ordering = ['id']

    def __str__(self):
        return f"{self.quantity} × {self.option_name}"


# ── Digital gifts (roadmap 2.3) ───────────────────────────────


def wishlist_item_image_path(instance, filename):
    ext = filename.rsplit('.', 1)[-1].lower() if '.' in filename else 'jpg'
    owner = instance.gift_page.owner
    return f"{_safe_username(owner)}/gifts/{instance.gift_page_id}/{instance.id}.{ext}"


class GiftPage(models.Model):
    """Where guests give a celebration's or an event's hosts money: any amount,
    or towards something on the wishlist. One per celebration or event."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)  # public link
    celebration = models.OneToOneField(
        Celebration, null=True, blank=True, on_delete=models.CASCADE, related_name='gift_page',
    )
    event = models.OneToOneField(Event, null=True, blank=True, on_delete=models.CASCADE, related_name='gift_page')
    title = models.CharField(max_length=120, default='Gifts')
    message = models.TextField(blank=True, default='')
    accepts_cash = models.BooleanField(default=True, help_text='Guests can give any amount, not just wishlist items.')
    # Shown to guests who give by bank transfer.
    bank_name = models.CharField(max_length=100, blank=True, default='')
    account_number = models.CharField(max_length=10, blank=True, default='')
    account_name = models.CharField(max_length=150, blank=True, default='')
    is_open = models.BooleanField(default=True)
    online_payments = models.BooleanField(default=False, help_text='Guests can give in the app (Paystack).')
    # The live gift wall on a screen at the venue (see gift_wall.py).
    wall_on = models.BooleanField(default=False)
    wall_review = models.BooleanField(default=False, help_text='A gift shows only after the hosts approve it.')
    wall_key = models.CharField(max_length=48, blank=True, default='', db_index=True)  # the screen's secret link
    created_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                check=(
                    models.Q(celebration__isnull=False, event__isnull=True)
                    | models.Q(celebration__isnull=True, event__isnull=False)
                ),
                name='gift_page_for_celebration_or_event',
            ),
        ]

    def __str__(self):
        return f"{self.title} · {self.target.name}"

    @property
    def target(self):
        return self.celebration or self.event

    @property
    def owner(self):
        return self.target.owner


class WishlistItem(models.Model):
    """Something the hosts would like. Several guests can chip in towards it."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    gift_page = models.ForeignKey(GiftPage, on_delete=models.CASCADE, related_name='items')
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=300, blank=True, default='')
    price_kobo = models.PositiveIntegerField(help_text='Price in kobo (₦1 = 100 kobo).')
    allow_partial = models.BooleanField(default=True, help_text='Guests can give part of the price.')
    image = models.ImageField(upload_to=wishlist_item_image_path, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['sort_order', 'created_at']

    def __str__(self):
        return f"{self.name} ({self.gift_page.title})"


class Gift(models.Model):
    """One guest's gift. The id is the giver's private link to it."""

    class Status(models.TextChoices):
        PENDING = 'pending', 'Waiting to be received'
        RECEIVED = 'received', 'Received'
        CANCELLED = 'cancelled', 'Not received'

    class Method(models.TextChoices):
        TRANSFER = 'transfer', 'Bank transfer'
        CASH = 'cash', 'Cash'
        ONLINE = 'online', 'Given in the app'

    class WallState(models.TextChoices):
        AUTO = '', 'Not looked at'
        SHOWN = 'shown', 'Approved'
        HIDDEN = 'hidden', 'Hidden'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    gift_page = models.ForeignKey(GiftPage, on_delete=models.PROTECT, related_name='gifts')
    item = models.ForeignKey(WishlistItem, null=True, blank=True, on_delete=models.PROTECT, related_name='gifts')
    # Who gave it, when they came from their own invitation link.
    invitation = models.ForeignKey(
        Invitation, null=True, blank=True, on_delete=models.SET_NULL, related_name='gifts',
    )
    celebration_guest = models.ForeignKey(
        CelebrationGuest, null=True, blank=True, on_delete=models.SET_NULL, related_name='gifts',
    )
    giver_name = models.CharField(max_length=120)
    giver_phone = models.CharField(max_length=20, blank=True, default='')
    giver_email = models.EmailField(blank=True, default='')
    message = models.TextField(blank=True, default='', max_length=1000)
    amount_kobo = models.PositiveIntegerField()
    # Added on top for in-app gifts only; the host receives the amount.
    fee_kobo = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    payment_method = models.CharField(max_length=12, choices=Method.choices, blank=True, default='')
    transfer_claimed_at = models.DateTimeField(null=True, blank=True)
    received_at = models.DateTimeField(null=True, blank=True)
    confirmed_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    thanked_at = models.DateTimeField(null=True, blank=True)
    paystack_reference = models.CharField(max_length=64, unique=True, null=True, blank=True)
    paystack_transaction_id = models.CharField(max_length=32, blank=True, default='')
    channel = models.CharField(max_length=32, blank=True, default='')
    added_by_host = models.BooleanField(default=False)
    consent_at = models.DateTimeField(null=True, blank=True)
    # The sender's yes to showing their name and message on the gift wall.
    wall_consent_at = models.DateTimeField(null=True, blank=True)
    wall_show_amount = models.BooleanField(default=False)
    wall_state = models.CharField(max_length=8, choices=WallState.choices, blank=True, default=WallState.AUTO)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['gift_page', 'status'])]

    def __str__(self):
        return f"{self.giver_name} · {self.amount_kobo / 100:,.0f} NGN · {self.get_status_display()}"

    @property
    def total_kobo(self) -> int:
        return self.amount_kobo + self.fee_kobo


def card_print_path(instance, filename):
    return f"card_prints/{instance.event_id}/{instance.id}.pdf"


def private_storage():
    # The PDF holds every guest's gate QR: kept out of public media and only
    # served through the signed-in download endpoint.
    from django.core.files.storage import storages
    return storages['private']


class CardPrint(models.Model):
    """A PDF of guests' invitation cards for printing (roadmap 2.5)."""

    class Layout(models.TextChoices):
        A5 = 'a5', 'One card per A5 page'
        A4 = 'a4', 'Four cards per A4 sheet'

    class Status(models.TextChoices):
        QUEUED = 'queued', 'Queued'
        RUNNING = 'running', 'Making the PDF'
        DONE = 'done', 'Ready'
        FAILED = 'failed', 'Failed'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='card_prints')
    requested_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    layout = models.CharField(max_length=2, choices=Layout.choices, default=Layout.A5)
    tag = models.CharField(max_length=100, blank=True, default='')
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.QUEUED)
    card_count = models.PositiveIntegerField(default=0)
    file = models.FileField(upload_to=card_print_path, storage=private_storage, blank=True)
    error = models.CharField(max_length=300, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.event} · {self.get_layout_display()} · {self.get_status_display()}"


# ── Planners (roadmap 2.6) ────────────────────────────────────


class PlannerPlan(models.Model):
    """A pass a planner buys for a number of days. It unlocks every paid
    feature on up to `event_limit` upcoming events they own or plan.
    Prices and limits are edited in the Django admin."""

    code = models.SlugField(max_length=32, unique=True)
    name = models.CharField(max_length=60)
    days = models.PositiveSmallIntegerField(help_text='How long one pass lasts.')
    price_kobo = models.PositiveIntegerField(help_text='Price in kobo (₦1 = 100 kobo).')
    event_limit = models.PositiveSmallIntegerField(default=10, help_text='Upcoming events covered at once.')
    monthly_guest_limit = models.PositiveIntegerField(
        null=True, blank=True,
        help_text='Guests a month that can be added across covered events. Leave empty for no limit.',
    )
    extra_pack_price_kobo = models.PositiveIntegerField(
        null=True, blank=True,
        help_text='Price in kobo of 100 more guests for the current month. Leave empty to not sell them.',
    )
    is_active = models.BooleanField(default=True, help_text='Inactive plans cannot be bought.')
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['sort_order', 'price_kobo']

    def __str__(self):
        return f"{self.name} (₦{self.price_kobo // 100:,} / {self.days} days)"


class PlannerClient(models.Model):
    """Someone a planner works for. Private to that planner."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    planner = models.ForeignKey(User, on_delete=models.CASCADE, related_name='planner_clients')
    name = models.CharField(max_length=120)
    phone = models.CharField(max_length=20, blank=True, default='')
    email = models.EmailField(blank=True, default='')
    notes = models.TextField(blank=True, default='', max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = [Lower('name'), 'created_at']

    def __str__(self):
        return f"{self.name} (client of {self.planner})"


class PlannerEvent(models.Model):
    """A planner's own notes on an event they run: which client it is for,
    and whether their planner plan covers it."""

    planner = models.ForeignKey(User, on_delete=models.CASCADE, related_name='planner_events')
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='planner_links')
    client = models.ForeignKey(
        PlannerClient, null=True, blank=True, on_delete=models.SET_NULL, related_name='event_links',
    )
    covered = models.BooleanField(default=False)
    show_brand = models.BooleanField(
        default=False, help_text="Guests see the planner's name and logo while their plan covers the event.",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['planner', 'event'], name='unique_planner_event'),
        ]
        indexes = [models.Index(fields=['event', 'covered'])]

    def __str__(self):
        return f"{self.planner} · {self.event.name}{' (covered)' if self.covered else ''}"


# ── Refunds (roadmap 2.7) ─────────────────────────────────────


class Refund(models.Model):
    """Money returned on a plan payment, started by staff and sent through Paystack."""

    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        PROCESSED = 'processed', 'Refunded'
        FAILED = 'failed', 'Failed'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name='refunds')
    amount_kobo = models.PositiveIntegerField()
    reason = models.CharField(max_length=300)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    paystack_refund_id = models.CharField(max_length=32, blank=True, default='')
    failure_reason = models.CharField(max_length=255, blank=True, default='')
    # A full refund takes back what was bought (the event's tier or the pass days).
    undid_purchase = models.BooleanField(default=False)
    # Pass time removed by this refund, given back if the refund fails.
    pass_time_taken = models.DurationField(null=True, blank=True)
    requested_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Refund ₦{self.amount_kobo / 100:,.0f} on {self.payment.reference} ({self.status})"


# ── Wallet passes (workplan A2) ───────────────────────────────


class WalletPass(models.Model):
    """A guest's entry pass that was added to Apple Wallet or requested for
    Google Wallet. `fingerprint` is what the pass last showed; when an edit
    changes it, the pass is pushed again (see invitations/wallet.py)."""

    invitation = models.OneToOneField(Invitation, on_delete=models.CASCADE, related_name='wallet_pass')
    fingerprint = models.CharField(max_length=64, blank=True, default='')
    google_requested = models.BooleanField(default=False)
    # A change not yet delivered to Apple devices / Google. Kept until the push
    # or PATCH succeeds, so a failed delivery is retried.
    apple_pending = models.BooleanField(default=False)
    google_pending = models.BooleanField(default=False)
    # When the pass content last changed; Apple devices ask "what changed since".
    changed_at = models.DateTimeField(default=timezone.now, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Wallet pass for {self.invitation_id}"


class AppleWalletDevice(models.Model):
    """A phone or watch that holds at least one bidden pass in Apple Wallet."""

    device_library_id = models.CharField(max_length=128, unique=True)
    push_token = models.CharField(max_length=200)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.device_library_id


class AppleWalletRegistration(models.Model):
    device = models.ForeignKey(AppleWalletDevice, on_delete=models.CASCADE, related_name='registrations')
    wallet_pass = models.ForeignKey(WalletPass, on_delete=models.CASCADE, related_name='apple_registrations')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['device', 'wallet_pass'], name='unique_apple_wallet_registration'),
        ]


class WrongGuess(models.Model):
    """One wrong PIN or password, kept for a day (see limits.py). The key is a
    hash, so no address or email is stored."""

    key = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        indexes = [models.Index(fields=['key', 'created_at'], name='wrong_guess_key_time')]


class SignupPromptCount(models.Model):
    """How often guests saw and tapped each "host your own" wording in a day.
    Totals only, nothing about the guest (see signups.py)."""

    day = models.DateField()
    place = models.CharField(max_length=32)
    wording = models.CharField(max_length=8)
    shown = models.PositiveIntegerField(default=0)
    tapped = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['day', 'place', 'wording'], name='unique_signup_prompt_day')]


class ReferralCredit(models.Model):
    """Credit a host earned by bringing another host, or used on a plan (see referrals.py)."""

    class Kind(models.TextChoices):
        EARNED = 'earned', 'Earned'
        SPENT = 'spent', 'Used'

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='referral_credits')
    kind = models.CharField(max_length=8, choices=Kind.choices)
    amount_kobo = models.PositiveIntegerField()
    # The payment that earned it (the friend's) or used it (the host's own).
    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name='referral_credits')
    friend = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    void_at = models.DateTimeField(null=True, blank=True, help_text='Set when the payment was fully refunded.')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['user', 'kind'])]
        constraints = [
            models.UniqueConstraint(
                fields=['friend'], condition=models.Q(kind='earned', void_at__isnull=True), name='one_credit_per_friend',
            ),
            models.UniqueConstraint(fields=['payment', 'kind'], name='one_credit_entry_per_payment'),
        ]

    def __str__(self):
        return f"{self.user} {self.kind} ₦{self.amount_kobo // 100:,}"


class BalanceAlert(models.Model):
    """The last low-balance warning emailed to staff (see balance_alerts.py).
    Removed once the account is topped up."""

    class Level(models.TextChoices):
        LOW = 'low', 'Low'
        URGENT = 'urgent', 'Urgent'
        EMPTY = 'empty', 'Used up'

    provider = models.CharField(max_length=20, unique=True)
    level = models.CharField(max_length=8, choices=Level.choices)
    sent_at = models.DateTimeField()

    def __str__(self):
        return f"{self.provider}: {self.level}"
