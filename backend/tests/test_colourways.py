"""Colour options for themes (B6): the card colours follow the host's pick,
and the backend knows the same options as the web app."""

import re
from pathlib import Path

import pytest

from invitations.cards import COLOURWAYS, STYLES, style_for

WEB_COLOURWAYS = Path(__file__).resolve().parents[2] / 'web' / 'src' / 'themes' / 'colourways.ts'


def test_card_uses_the_hosts_colour_option():
    base = style_for('trad')
    royal = style_for('trad', 'royal')
    assert royal.accent == '#1F3F8A' and royal.bg == '#EEF1F6'
    assert royal.extra['green'] == '#13285A'
    # Fonts, wording and the motif stay the theme's own.
    assert (royal.display, royal.kicker, royal.motif) == (base.display, base.kicker, base.motif)


def test_unknown_or_classic_colour_option_keeps_the_theme_as_designed():
    for colourway in ('', 'classic', 'not-a-colour'):
        assert style_for('wedding', colourway) == STYLES['wedding']
    assert style_for('', 'sage') == STYLES['']


def test_every_card_colour_option_keeps_the_extras_its_motif_needs():
    for theme, options in COLOURWAYS.items():
        for colourway in options:
            assert set(style_for(theme, colourway).extra) == set(STYLES[theme].extra), (theme, colourway)


@pytest.mark.skipif(not WEB_COLOURWAYS.exists(), reason='web app not checked out alongside')
def test_backend_and_web_list_the_same_colour_options():
    source = WEB_COLOURWAYS.read_text()
    body = source[source.index('export const COLOURWAYS'):source.index('export function colourwaysFor')]
    web: dict[str, set[str]] = {}
    for match in re.finditer(r"^  (\w+): \[(.*?)^  \],", body, re.S | re.M):
        theme, block = match.group(1), match.group(2)
        web[theme] = set(re.findall(r"^    \{\n      id: '(\w+)'", block, re.M))
    assert set(web) == set(COLOURWAYS)
    for theme, ids in web.items():
        assert ids == set(COLOURWAYS[theme]), theme


def test_every_card_style_is_a_guest_page_look_and_draws():
    """New themes (B6) plug in once: a card style makes the theme a look too."""
    from unittest import mock

    from invitations.cards import render_card
    from invitations.looks import LOOKS
    from invitations.models import Event, Invitation

    assert LOOKS == {theme for theme in STYLES if theme}
    assert 'introduction' in LOOKS
    for theme in LOOKS:
        for colourway in ('', *COLOURWAYS.get(theme, {})):
            event = Event(name='Emeka & Folake', date='2027-03-06', theme=theme, theme_data={'colourway': colourway})
            with mock.patch('invitations.cards._brand', return_value=None):
                image = render_card(Invitation(event=event, name='Ngozi Eze'), show_watermark=False)
            assert image.size[0] > 0, (theme, colourway)


def test_jubilee_card_line_names_the_milestone():
    from invitations.cards import _jubilee_line

    assert _jubilee_line({'age': '70'}) == '70th Birthday'
    assert _jubilee_line({'age': '51st', 'milestone': 'Wedding anniversary'}) == '51st Wedding anniversary'
    assert _jubilee_line({'age': '62'}) == '62nd Birthday'
    assert _jubilee_line({'age': '113'}) == '113th Birthday'
    assert _jubilee_line({'milestone': 'Birthday'}) == ''
