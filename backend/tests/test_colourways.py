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
