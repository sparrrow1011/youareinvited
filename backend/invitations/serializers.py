import re
import json
from rest_framework import serializers
from .models import Invitation, EventScheduleItem, EventGiftLink
from .models import MAX_PARTY_SIZE
from . import guest_refs
from .branding import brand_payload


def _validate_phone(value):
    """Store guest numbers as +234…; numbers without a country code are Nigerian."""
    from .phones import InvalidPhoneNumber, normalize_phone

    try:
        return normalize_phone(value) or None
    except InvalidPhoneNumber:
        raise serializers.ValidationError(
            'Enter a valid phone number, e.g. 0803 123 4567 or +44 7911 123456.'
        )


class InvitationSerializer(serializers.ModelSerializer):
    event = serializers.UUIDField(source='event_id', read_only=True)
    event_name = serializers.CharField(source='event.name', read_only=True)
    event_date = serializers.DateField(source='event.date', read_only=True)
    event_start_time = serializers.TimeField(source='event.start_time', read_only=True)
    event_venue_name = serializers.CharField(source='event.venue_name', read_only=True)
    event_venue_address = serializers.CharField(source='event.venue_address', read_only=True)
    event_google_maps_url = serializers.CharField(source='event.google_maps_url', read_only=True)
    event_parking_info = serializers.CharField(source='event.parking_info', read_only=True)
    event_dress_code = serializers.CharField(source='event.dress_code', read_only=True)
    event_hotel_info = serializers.CharField(source='event.hotel_info', read_only=True)
    event_travel_note = serializers.CharField(source='event.travel_note', read_only=True)
    event_theme = serializers.CharField(source='event.theme', read_only=True)
    event_hashtag = serializers.CharField(source='event.hashtag', read_only=True)
    event_thank_you_message = serializers.CharField(source='event.thank_you_message', read_only=True)
    event_photo_wall_on = serializers.SerializerMethodField()
    event_wishes_mode = serializers.CharField(source='event.wishes_mode', read_only=True)
    event_is_over = serializers.BooleanField(source='event.is_over', read_only=True)
    event_occasion = serializers.CharField(source='event.occasion', read_only=True)
    event_theme_data = serializers.JSONField(source='event.theme_data', read_only=True)
    event_theme_hero_image = serializers.SerializerMethodField()
    event_theme_secondary_image = serializers.SerializerMethodField()
    event_guest_app_template = serializers.CharField(source='event.guest_app_template', read_only=True)
    event_features = serializers.SerializerMethodField()
    event_schedule_items = serializers.SerializerMethodField()
    event_gift_links = serializers.SerializerMethodField()
    event_meal_menu = serializers.SerializerMethodField()
    # Only dishes still on the menu. Guests change it with their reply.
    meal_choices = serializers.SerializerMethodField()
    gift_page = serializers.SerializerMethodField()
    aso_ebis = serializers.SerializerMethodField()
    # For the gift and aso-ebi links, in place of the id (which opens the guest's entry pass).
    guest_ref = serializers.SerializerMethodField()
    event_has_template = serializers.SerializerMethodField()
    invitation_url = serializers.SerializerMethodField()
    whatsapp_share_url = serializers.SerializerMethodField()
    brand_name = serializers.SerializerMethodField()
    brand_logo_url = serializers.SerializerMethodField()
    show_event_branding = serializers.SerializerMethodField()
    brand_by = serializers.SerializerMethodField()
    wallet = serializers.SerializerMethodField()

    class Meta:
        model = Invitation
        fields = [
            'id',
            'event',
            'event_name',
            'event_date',
            'event_start_time',
            'event_venue_name',
            'event_venue_address',
            'event_google_maps_url',
            'event_parking_info',
            'event_dress_code',
            'event_hotel_info',
            'event_travel_note',
            'event_theme',
            'event_hashtag',
            'event_thank_you_message',
            'event_photo_wall_on',
            'event_wishes_mode',
            'event_is_over',
            'event_occasion',
            'event_theme_data',
            'event_theme_hero_image',
            'event_theme_secondary_image',
            'event_guest_app_template',
            'event_features',
            'event_schedule_items',
            'event_gift_links',
            'event_meal_menu',
            'gift_page',
            'aso_ebis',
            'guest_ref',
            'event_has_template',
            'name',
            'seat_number',
            'tag',
            'table_number',
            'group_label',
            'qr_code',
            'e_invite_image',
            'view_count',
            'first_viewed_at',
            'last_viewed_at',
            'checked_in',
            'checked_in_at',
            'rsvp_attending',
            'rsvp_responded_at',
            'rsvp_guest_count',
            'party_size',
            'arrived_count',
            'meal_preference',
            'meal_choices',
            'allergies',
            'allergies_consent_at',
            'needs_parking',
            'needs_hotel_info',
            'rsvp_note',
            'phone_number',
            'whatsapp_sent_at',
            'created_at',
            'updated_at',
            'invitation_url',
            'whatsapp_share_url',
            'brand_name',
            'brand_logo_url',
            'show_event_branding',
            'brand_by',
            'details_removed_at',
            'wallet',
        ]
        read_only_fields = [
            'id', 'event', 'qr_code', 'e_invite_image', 'details_removed_at',
            'view_count', 'first_viewed_at', 'last_viewed_at',
            'checked_in_at', 'created_at', 'updated_at',
            'whatsapp_sent_at', 'rsvp_responded_at',
            'checked_in', 'arrived_count',
            # Health data: only the guest can give it, with their consent (see RSVPSerializer).
            'allergies', 'allergies_consent_at',
        ]
        extra_kwargs = {'party_size': {'min_value': 1, 'max_value': MAX_PARTY_SIZE}}

    def get_event_photo_wall_on(self, obj) -> bool:
        from .photo_wall import is_live  # avoids a circular import

        return is_live(obj.event)

    def get_event_has_template(self, obj):
        return obj.event.has_template() if obj.event_id else False

    def get_event_theme_hero_image(self, obj):
        try:
            return obj.event.theme_hero_image.url if obj.event_id and obj.event.theme_hero_image else None
        except ValueError:
            return None

    def get_event_theme_secondary_image(self, obj):
        try:
            return obj.event.theme_secondary_image.url if obj.event_id and obj.event.theme_secondary_image else None
        except ValueError:
            return None

    def get_event_schedule_items(self, obj):
        return EventScheduleItemSerializer(obj.event.schedule_items.all(), many=True).data

    def get_event_gift_links(self, obj):
        links = [link for link in obj.event.gift_links.all() if link.is_active]
        return EventGiftLinkSerializer(links, many=True).data

    def get_event_meal_menu(self, obj) -> list:
        return obj.event.meal_menu or []

    def get_meal_choices(self, obj) -> dict:
        from .meals import choices_of  # avoids a circular import

        return choices_of(obj, obj.event.meal_menu)

    def get_guest_ref(self, obj) -> str:
        return guest_refs.ref_for(obj)

    def get_gift_page(self, obj):
        from .gifts import open_gift_page_for_event

        page = open_gift_page_for_event(obj.event)
        return {'id': str(page.id), 'title': page.title} if page else None

    def get_aso_ebis(self, obj) -> list[dict]:
        from .asoebi import links_for_event

        # Looked up once per event, as for the brand below.
        cache = self.context.setdefault('aso_ebis', {})
        if obj.event_id not in cache:
            cache[obj.event_id] = links_for_event(obj.event)
        return cache[obj.event_id]

    def get_event_features(self, obj):
        # Once per event, like _brand below.
        cache = self.context.setdefault('features', {})
        if obj.event_id not in cache:
            cache[obj.event_id] = effective_features(obj.event)
        return cache[obj.event_id]

    def validate_phone_number(self, value):
        if value and self.instance is not None and getattr(self.instance, 'details_removed_at', None):
            raise serializers.ValidationError('This guest removed their details, so their number can’t be added back.')
        return _validate_phone(value)

    def get_invitation_url(self, obj):
        return obj.get_invitation_url()

    def _brand(self, obj):
        # Looked up once per event, so long guest lists don't repeat it for every row.
        cache = self.context.setdefault('brands', {})
        if obj.event_id not in cache:
            cache[obj.event_id] = brand_payload(obj.event if obj.event_id else None)
        return cache[obj.event_id]

    def get_whatsapp_share_url(self, obj):
        import urllib.parse
        invitation_url = obj.get_invitation_url()
        template = obj.event.whatsapp_message_template if obj.event_id else ''
        brand = self._brand(obj)
        if template.strip():
            from .invite_message import render

            inviter = brand['brand_name']
            if brand['brand_by'] == 'planner':  # the hosts invite, not their planner
                from .members import public_host_name
                inviter = public_host_name(obj.event.owner)
            message = render(template, obj, brand_name=inviter)
        else:
            greeting = (
                f"{brand['brand_name']} invited you! 🎉"
                if brand['brand_by'] == 'host' and brand['brand_name']
                else "You're invited! 🎉"
            )
            message = (
                f"{greeting}\n\n"
                f"Name: {obj.name}\nSeat: {obj.seat_number}\n\n"
                f"View your invitation: {invitation_url}"
            )

        # Include phone number in wa.me link if available
        encoded_message = urllib.parse.quote(message)
        if obj.phone_number:
            from .phones import digits_only

            return f"https://wa.me/{digits_only(obj.phone_number)}?text={encoded_message}"
        else:
            return f"https://wa.me/?text={encoded_message}"

    def get_brand_name(self, obj):
        return self._brand(obj)['brand_name']

    def get_brand_logo_url(self, obj):
        return self._brand(obj)['brand_logo_url']

    def get_show_event_branding(self, obj):
        return self._brand(obj)['show_event_branding']

    def get_brand_by(self, obj):
        return self._brand(obj)['brand_by']

    # Only the event's hosts see these. Anyone holding an invitation link is treated
    # as the guest: the guest page never uses them, and a forwarded link must not
    # give away the guest's phone number or the host's figures (NDPA s.24).
    HOST_ONLY_FIELDS = ('phone_number', 'view_count', 'first_viewed_at', 'last_viewed_at', 'whatsapp_sent_at')

    def _sees_host_fields(self, obj) -> bool:
        request = self.context.get('request')
        if request is None:
            return True  # built in server code for a host or usher action, not a public view
        from . import access

        cache = self.context.setdefault('_manages_event', {})
        if obj.event_id not in cache:
            cache[obj.event_id] = access.can_manage(obj.event, request.user)
        return cache[obj.event_id]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not self._sees_host_fields(instance):
            for field in self.HOST_ONLY_FIELDS:
                data.pop(field, None)
        return data

    def get_wallet(self, obj):
        """Which wallet buttons the guest page can show."""
        from . import wallet

        return wallet.availability()


class InvitationCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Invitation
        fields = ['name', 'seat_number', 'tag', 'event', 'phone_number', 'party_size', 'whatsapp_sent_at']
        read_only_fields = ['whatsapp_sent_at']
        extra_kwargs = {
            'party_size': {'required': False, 'min_value': 1, 'max_value': MAX_PARTY_SIZE},
            'name': {'required': True, 'allow_blank': False},
            'seat_number': {'required': False, 'allow_blank': True},
            'tag': {'required': False, 'allow_blank': True},
            'phone_number': {'required': False, 'allow_blank': True, 'allow_null': True},
        }

    def validate_phone_number(self, value):
        return _validate_phone(value)

    def validate_event(self, event):
        # Without this, any signed-in user could add guests to someone else's event.
        from . import access  # avoids a circular import

        request = self.context.get('request')
        if event is None or request is None or not access.can_manage(event, request.user):
            raise serializers.ValidationError('Event not found.')
        return event


class CheckInSerializer(serializers.Serializer):
    checked_in = serializers.BooleanField(read_only=True)
    checked_in_at = serializers.DateTimeField(read_only=True)


class RSVPSerializer(serializers.Serializer):
    """Details left out (a quick yes or no from the celebration page) keep what the
    guest saved before; sending them blank clears them."""
    attending = serializers.BooleanField()
    guest_count = serializers.IntegerField(min_value=1, max_value=MAX_PARTY_SIZE, required=False, default=1)
    meal_preference = serializers.CharField(max_length=120, allow_blank=True, required=False)
    # {dish id: how many}; checked against the event's menu in the view.
    meal_choices = serializers.DictField(
        child=serializers.IntegerField(min_value=0, max_value=MAX_PARTY_SIZE), required=False,
    )
    allergies = serializers.CharField(max_length=500, allow_blank=True, required=False)
    allergies_consent = serializers.BooleanField(required=False, default=False)
    needs_parking = serializers.BooleanField(required=False)
    needs_hotel_info = serializers.BooleanField(required=False)
    note = serializers.CharField(max_length=500, allow_blank=True, required=False)

    def validate(self, attrs):
        if attrs.get('allergies') and not attrs['allergies_consent']:
            raise serializers.ValidationError({
                'allergies_consent': 'Tick the box to share your allergies with the host, or clear them.',
            })
        return attrs


from .models import Event


class SetSecurityPinSerializer(serializers.Serializer):
    pin = serializers.RegexField(r'^\d{4,6}$', allow_null=True)


class EventScheduleItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = EventScheduleItem
        fields = ['id', 'time', 'title', 'description', 'sort_order']
        read_only_fields = ['id']


class EventGiftLinkSerializer(serializers.ModelSerializer):
    class Meta:
        model = EventGiftLink
        fields = ['id', 'title', 'url', 'description', 'is_active', 'sort_order']
        read_only_fields = ['id']

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Title is required.')
        return value

    def validate_description(self, value):
        return value.strip()


def effective_features(event) -> dict:
    """Stored feature flags, with `gallery` reflecting the event's plan."""
    from .plans import event_plan  # avoids a circular import

    return {**(event.features or {}), 'gallery': event_plan(event).gallery}


class EventSerializer(serializers.ModelSerializer):
    has_security_pin = serializers.SerializerMethodField()
    plan = serializers.SerializerMethodField()
    my_role = serializers.SerializerMethodField()
    owner_name = serializers.SerializerMethodField()
    celebration = serializers.SerializerMethodField()
    schedule_items = EventScheduleItemSerializer(many=True, required=False)
    gift_links = EventGiftLinkSerializer(many=True, required=False)
    # ImageFields use default writes for uploads; to_representation converts
    # stored files to URL strings for reads.

    class Meta:
        model = Event
        fields = [
            'id', 'owner', 'name', 'date', 'description',
            'start_time', 'venue_name', 'venue_address', 'google_maps_url',
            'parking_info', 'hotel_info', 'travel_note', 'dress_code',
            'background_image', 'theme_hero_image', 'theme_secondary_image',
            'qr_zone', 'name_zone', 'tag_zone',
            'created_at', 'has_security_pin', 'whatsapp_message_template',
            'theme', 'theme_data', 'guest_app_template', 'schedule_items', 'occasion',
            'gift_links', 'features', 'plan', 'my_role', 'owner_name', 'hashtag',
            'guest_consent_at', 'celebration', 'thank_you_message', 'wishes_mode', 'meal_menu',
        ]
        # features are set by staff (superadmin) and by payments, never by organizers.
        read_only_fields = ['id', 'owner', 'created_at', 'features', 'guest_consent_at']

    def validate_meal_menu(self, value):
        from .meals import clean_menu  # avoids a circular import

        return clean_menu(value, self.instance.meal_menu if self.instance else None)

    def validate_hashtag(self, value):
        """One tag, no spaces: '#Ada Tolu 2027' becomes '#AdaTolu2027'."""
        tag = ''.join((value or '').split()).lstrip('#')
        if not tag:
            return ''
        if not re.fullmatch(r'[\w]+', tag):
            raise serializers.ValidationError('Use letters, numbers and underscores only, like #AdaTolu2027.')
        if len(tag) > 59:
            raise serializers.ValidationError('Keep the hashtag under 60 characters.')
        return f'#{tag}'

    def get_celebration(self, obj):
        celebration = obj.celebration
        return {'id': str(celebration.id), 'name': celebration.name} if celebration else None

    def get_has_security_pin(self, obj):
        return obj.security_pin is not None

    def get_my_role(self, obj):
        """The requesting user's role: owner, co_host, planner or usher."""
        from .access import role_for  # avoids a circular import

        request = self.context.get('request')
        return role_for(obj, request.user) if request else None

    def get_owner_name(self, obj):
        owner = obj.owner
        return (owner.get_full_name().strip() or owner.email or owner.username) if owner else ''

    def get_plan(self, obj):
        from .plans import plan_summary  # avoids a circular import

        return plan_summary(obj)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['features'] = effective_features(instance)
        data['meal_menu'] = instance.meal_menu or []
        # Convert the ImageField to a URL string (or None)
        for field_name in ('background_image', 'theme_hero_image', 'theme_secondary_image'):
            try:
                data[field_name] = getattr(instance, field_name).url if getattr(instance, field_name) else None
            except Exception:
                data[field_name] = None
        return data

    def _parse_zone(self, value):
        if isinstance(value, str):
            try:
                return json.loads(value)
            except (json.JSONDecodeError, TypeError):
                return None
        return value

    def validate_qr_zone(self, value):
        return self._parse_zone(value)

    def validate_name_zone(self, value):
        return self._parse_zone(value)

    def validate_tag_zone(self, value):
        return self._parse_zone(value)

    def create(self, validated_data):
        schedule_items = validated_data.pop('schedule_items', [])
        gift_links = validated_data.pop('gift_links', [])
        event = super().create(validated_data)
        self._replace_schedule_items(event, schedule_items)
        self._replace_gift_links(event, gift_links)
        return event

    def update(self, instance, validated_data):
        schedule_items = validated_data.pop('schedule_items', None)
        gift_links = validated_data.pop('gift_links', None)
        # Save only what was sent: a payment or a running send can change the rest meanwhile.
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save(update_fields=list(validated_data))
        event = instance
        if schedule_items is not None:
            self._replace_schedule_items(event, schedule_items)
        if gift_links is not None:
            self._replace_gift_links(event, gift_links)
        return event

    def _replace_schedule_items(self, event, schedule_items):
        if schedule_items is None:
            return

        event.schedule_items.all().delete()
        EventScheduleItem.objects.bulk_create([
            EventScheduleItem(
                event=event,
                time=item['time'],
                title=item['title'],
                description=item.get('description', ''),
                sort_order=item.get('sort_order', index),
            )
            for index, item in enumerate(schedule_items)
        ])

    def _replace_gift_links(self, event, gift_links):
        if gift_links is None:
            return

        event.gift_links.all().delete()
        EventGiftLink.objects.bulk_create([
            EventGiftLink(
                event=event,
                title=item['title'],
                url=item['url'],
                description=item.get('description', ''),
                is_active=item.get('is_active', True),
                sort_order=item.get('sort_order', index),
            )
            for index, item in enumerate(gift_links)
        ])
