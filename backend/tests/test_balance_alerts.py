"""The email staff get when the Twilio balance runs low."""

from datetime import timedelta
from io import StringIO

import pytest
import requests
from django.core import mail
from django.core.management import call_command
from django.utils import timezone

from invitations import balance_alerts
from invitations.balance_alerts import check_twilio_balance
from invitations.models import BalanceAlert

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def twilio(settings, monkeypatch):
    """Twilio's answer to the balance request; change `balance` or `status` to suit."""
    settings.WHATSAPP_PROVIDER = 'twilio'
    settings.TWILIO_ACCOUNT_SID = 'ACtest'
    settings.TWILIO_AUTH_TOKEN = 'token_for_tests'
    settings.TWILIO_LOW_BALANCE = '20'
    settings.ALERT_EMAILS = ['owner@example.com', 'ops@example.com']

    class Twilio:
        balance = '29.39'
        currency = 'USD'
        status = 200
        error = None
        calls = []

    Twilio.calls = []

    class Response:
        status_code = property(lambda self: Twilio.status)

        def json(self):
            return {'balance': Twilio.balance, 'currency': Twilio.currency}

    def get(url, auth=None, timeout=None):
        Twilio.calls.append((url, auth, timeout))
        if Twilio.error:
            raise Twilio.error
        return Response()

    monkeypatch.setattr(balance_alerts.requests, 'get', get)
    return Twilio


def check(twilio, balance):
    """Run the check at this balance; returns the subjects of any new emails."""
    twilio.balance = balance
    before = len(mail.outbox)
    sent = check_twilio_balance()
    new = [m.subject for m in mail.outbox[before:]]
    assert sent == bool(new)
    return new


def a_day_passes():
    BalanceAlert.objects.update(sent_at=timezone.now() - timedelta(days=1))


def test_no_email_while_the_balance_is_fine(twilio):
    assert check(twilio, '20.00') == []
    (url, auth, timeout), = twilio.calls
    assert url == 'https://api.twilio.com/2010-04-01/Accounts/ACtest/Balance.json'
    assert auth == ('ACtest', 'token_for_tests') and timeout


def test_one_email_when_it_drops_below_the_limit(twilio):
    assert check(twilio, '19.99') == ['Twilio balance is low ($19.99)']
    message = mail.outbox[0]
    assert message.to == ['owner@example.com', 'ops@example.com']
    assert 'about 353 invitations' in message.body
    assert 'token_for_tests' not in message.body and 'ACtest' not in message.body
    assert check(twilio, '12') == []
    a_day_passes()
    assert check(twilio, '11') == []


def test_urgent_email_repeats_daily(twilio):
    check(twilio, '19')
    assert check(twilio, '4.99') == ['Urgent: Twilio balance is low ($4.99)']
    assert check(twilio, '4') == []
    a_day_passes()
    assert check(twilio, '3') == ['Urgent: Twilio balance is low ($3.00)']


@pytest.mark.parametrize('balance', ['0', '-0.05'])
def test_running_out_is_told_straight_away(twilio, balance):
    check(twilio, '4')
    assert check(twilio, balance) == ['Twilio balance used up: WhatsApp messages are failing']
    assert check(twilio, balance) == []
    a_day_passes()
    assert len(check(twilio, balance)) == 1


def test_a_big_drop_sends_only_the_urgent_email(twilio):
    assert check(twilio, '25') == []
    assert check(twilio, '1') == ['Urgent: Twilio balance is low ($1.00)']
    assert check(twilio, '1') == []


def test_topping_up_makes_it_warn_again_next_time(twilio):
    check(twilio, '4')
    assert check(twilio, '50') == []
    assert not BalanceAlert.objects.exists()
    assert len(check(twilio, '19')) == 1


def test_a_small_top_up_still_warns_when_it_turns_urgent_again(twilio):
    check(twilio, '4')
    assert check(twilio, '10') == []
    assert check(twilio, '4') == ['Urgent: Twilio balance is low ($4.00)']


@pytest.mark.parametrize('change', [
    {'error': requests.ConnectionError('down')}, {'status': 401}, {'balance': None}, {'balance': 'NaN'}, {'balance': 'lots'},
])
def test_an_answer_we_cannot_use_changes_nothing(twilio, change):
    check(twilio, '4')
    for name, value in change.items():
        setattr(twilio, name, value)
    assert check_twilio_balance() is False
    assert len(mail.outbox) == 1 and BalanceAlert.objects.get().level == 'urgent'


def test_a_failed_email_is_tried_again(twilio, monkeypatch):
    def broken(*args, **kwargs):
        raise OSError('mail server down')

    with monkeypatch.context() as patch:
        patch.setattr(balance_alerts, 'send_mail', broken)
        assert check(twilio, '4') == []
    assert not BalanceAlert.objects.exists()
    assert len(check(twilio, '4')) == 1


def test_nobody_to_tell(twilio, settings, caplog):
    settings.ALERT_EMAILS = []
    assert check(twilio, '4') == []
    assert 'ALERT_EMAILS is empty' in caplog.text
    settings.ALERT_EMAILS = ['owner@example.com']  # added later: told straight away
    assert len(check(twilio, '4')) == 1


def test_not_checked_when_twilio_is_not_in_use(twilio, settings):
    settings.WHATSAPP_PROVIDER = 'meta'
    assert check(twilio, '1') == []
    assert twilio.calls == []


@pytest.mark.parametrize('typo', ['$20', 'NaN', '-5', '0'])
def test_a_mistyped_limit_falls_back_to_20(twilio, settings, typo):
    settings.TWILIO_LOW_BALANCE = typo
    assert check(twilio, '21') == []
    assert len(check(twilio, '19')) == 1


def test_other_currencies_get_no_invitation_count(twilio):
    twilio.currency = 'GBP'
    assert check(twilio, '10') == ['Twilio balance is low (10.00 GBP)']
    assert 'invitations. ' not in mail.outbox[0].body


def test_the_scheduler_runs_the_check(twilio):
    twilio.balance = '4'
    out = StringIO()
    call_command('send_due_reminders', stdout=out)
    assert 'Twilio balance is low' in out.getvalue() and len(mail.outbox) == 1


def test_an_error_in_an_earlier_step_does_not_skip_the_check(twilio, monkeypatch):
    def fail():
        raise RuntimeError('reminders broke')

    monkeypatch.setattr('invitations.management.commands.send_due_reminders.dispatch_due_reminders', fail)
    twilio.balance = '4'
    with pytest.raises(RuntimeError, match='reminders broke'):
        call_command('send_due_reminders')
    assert len(mail.outbox) == 1
