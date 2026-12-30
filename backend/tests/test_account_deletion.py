"""Hosts deleting their account, whatever they have in it."""
import pytest
from django.contrib.auth.models import User
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage

from invitations.models import (
    AppleWalletDevice, AppleWalletRegistration, AsoEbi, AsoEbiOption, AsoEbiOrder, AsoEbiOrderItem, Celebration, Event, EventPhoto, Gift, GiftPage,
    Invitation, Payment, PlanTier, UserProfile, WalletPass, WishlistItem,
)

URL = '/api/auth/delete/'


@pytest.fixture(autouse=True)
def media(settings, tmp_path, monkeypatch):
    settings.MEDIA_ROOT = tmp_path
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)


@pytest.fixture
def event(user):
    return Event.objects.create(owner=user, name='Ada & Tolu', date='2027-02-14')


def confirm(client, **body):
    return client.delete(URL, body, format='json')


def add_order(target):
    aso = AsoEbi.objects.create(**target)
    option = AsoEbiOption.objects.create(aso_ebi=aso, name='Gele', price_kobo=500000)
    order = AsoEbiOrder.objects.create(aso_ebi=aso, buyer_name='Bisi', subtotal_kobo=500000)
    AsoEbiOrderItem.objects.create(order=order, option=option, option_name='Gele', unit_price_kobo=500000)


def add_gift(target):
    page = GiftPage.objects.create(**target)
    item = WishlistItem.objects.create(gift_page=page, name='Pots', price_kobo=100000)
    Gift.objects.create(gift_page=page, item=item, giver_name='Bisi', amount_kobo=100000)


@pytest.mark.django_db
def test_paying_host_can_delete_and_the_payment_is_kept_without_them(auth_client, user, event):
    payment = Payment.objects.create(
        user=user, event=event, event_name=event.name, tier=PlanTier.objects.first(),
        amount_kobo=1500000, reference='ref-1', status=Payment.Status.SUCCESS,
    )
    assert confirm(auth_client, password='testpassword123').status_code == 204
    assert not User.objects.filter(pk=user.pk).exists()
    assert not Event.objects.filter(pk=event.pk).exists()
    payment.refresh_from_db()
    assert (payment.amount_kobo, payment.event_name, payment.event) == (1500000, '', None)
    kept = payment.user
    assert (kept.email, kept.first_name, kept.is_active) == ('', '', False)
    assert not kept.has_usable_password()


@pytest.mark.django_db
def test_host_with_orders_and_gifts_can_delete(auth_client, user, event):
    celebration = Celebration.objects.create(owner=user, name='Ada & Tolu')
    for target in ({'event': event}, {'celebration': celebration}):
        add_order(target)
        add_gift(target)
    assert confirm(auth_client, password='testpassword123').status_code == 204
    assert not AsoEbiOrder.objects.exists()
    assert not Gift.objects.exists()
    assert not Celebration.objects.exists()


@pytest.mark.django_db
def test_phones_holding_only_this_hosts_passes_are_forgotten(auth_client, user, other_user, event):
    theirs = Event.objects.create(owner=other_user, name='Other', date='2027-02-14')
    devices = {}
    for key, events in {'only-this': [event], 'both': [event, theirs]}.items():
        devices[key] = AppleWalletDevice.objects.create(device_library_id=key, push_token=key)
        for held in events:
            invitation = Invitation.objects.create(event=held, name=f'Bisi {key}')
            AppleWalletRegistration.objects.create(
                device=devices[key], wallet_pass=WalletPass.objects.create(invitation=invitation))
    assert confirm(auth_client, password='testpassword123').status_code == 204
    assert list(AppleWalletDevice.objects.all()) == [devices['both']]


@pytest.mark.django_db
def test_other_hosts_are_untouched(auth_client, user, other_user, event):
    theirs = Event.objects.create(owner=other_user, name='Other', date='2027-02-14')
    add_order({'event': theirs})
    add_gift({'event': theirs})
    Payment.objects.create(user=other_user, event=theirs, event_name='Other', amount_kobo=1, reference='ref-2')
    assert confirm(auth_client, password='testpassword123').status_code == 204
    assert AsoEbiOrder.objects.count() == 1 and Gift.objects.count() == 1
    assert Payment.objects.get().user == other_user


@pytest.mark.django_db
def test_wrong_password_is_refused(auth_client, user):
    for body in ({'password': 'nope'}, {}, {'email': user.email}):
        assert confirm(auth_client, **body).status_code == 400
    assert User.objects.filter(pk=user.pk).exists()


@pytest.mark.django_db
@pytest.mark.parametrize('unusable', [True, False])
def test_google_host_confirms_with_their_email(auth_client, user, unusable):
    user.password = ''  # how Google sign-up leaves it
    if unusable:
        user.set_unusable_password()
    user.save()
    assert auth_client.get('/api/auth/settings/').data['has_password'] is False
    assert confirm(auth_client).status_code == 400
    assert confirm(auth_client, email='someone@example.com').status_code == 400
    assert confirm(auth_client, email=' TestUser@example.com ').status_code == 204
    assert not User.objects.filter(pk=user.pk).exists()


@pytest.mark.django_db
def test_settings_say_when_there_is_a_password(auth_client):
    assert auth_client.get('/api/auth/settings/').data['has_password'] is True


def stored(name):
    return default_storage.save(name, ContentFile(b'x'))


@pytest.mark.django_db
def test_files_go_with_the_account(auth_client, user, other_user, event, django_capture_on_commit_callbacks):
    invitation = Invitation.objects.create(event=event, name='Bisi')
    Invitation.objects.filter(pk=invitation.pk).update(qr_code=stored('qr.png'), e_invite_image=stored('card.png'))
    photo = EventPhoto.objects.create(event=event)
    EventPhoto.objects.filter(pk=photo.pk).update(image=stored('photo.jpg'))
    UserProfile.objects.filter(user=user).update(brand_logo=stored('logo.png'))
    # Two hosts can share an artwork path; the other host still needs theirs.
    shared = stored('shared.png')
    Event.objects.filter(pk=event.pk).update(background_image=shared)
    Event.objects.create(owner=other_user, name='Other', date='2027-02-14', background_image=shared)

    with django_capture_on_commit_callbacks(execute=True):
        assert confirm(auth_client, password='testpassword123').status_code == 204
    for name in ('qr.png', 'card.png', 'photo.jpg', 'logo.png'):
        assert not default_storage.exists(name)
    assert default_storage.exists(shared)


@pytest.mark.django_db
def test_files_go_with_a_deleted_event(auth_client, event, django_capture_on_commit_callbacks):
    invitation = Invitation.objects.create(event=event, name='Bisi')
    Invitation.objects.filter(pk=invitation.pk).update(e_invite_image=stored('card.png'))
    with django_capture_on_commit_callbacks(execute=True):
        assert auth_client.delete(f'/api/events/{event.id}/').status_code == 204
    assert not default_storage.exists('card.png')
