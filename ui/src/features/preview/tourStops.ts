/**
 * The match popup tour: every dialog, menu, confirm, message and window a player can meet during a match, in the
 * order they tend to come up, stepped through one after another (MatchTour). Each stop is a preview screen; the
 * effects here open what a fixture alone can't (menus, a pinned preview, Preferences, Peek).
 */
import { useEffect } from 'react';
import type { CardView } from '@/bridge/types';
import { openPreferences, usePreferencesDialog } from '@/features/settings/preferences-store';
import { useTable } from '@/features/game/table-store';
import type { GameSession } from '@/state/games';
import { useModePicks } from '@/features/game/modePicks';

export const MATCH_TOUR: { group: string; stops: [key: string, label: string][] }[] = [
  {
    group: 'Starting the game',
    stops: [
      ['pop-starting', 'Choose who goes first'],
      ['pop-mulligan', 'Mulligan or keep'],
    ],
  },
  {
    group: 'Casting',
    stops: [
      ['game-tap', 'Tap your lands (click them), then Undo (Ctrl+Z)'],
      ['game-stacks', 'Identical permanents stack; tapped copies lie sideways in their stack'],
      ['game-choice', 'Choose ability (activated abilities)'],
      ['pop-adventure', 'Adventure: cast the creature or the Adventure'],
      ['pop-mdfc', 'Modal double-faced card: choose a face'],
      ['pop-split', 'Split card: either half, or fused'],
      ['pop-altcost', 'Alternative cost (Force of Will)'],
      ['pop-modes', 'Modal spell: choose two, one chosen'],
      ['pop-modes-done', 'Modal spell: one or more (with Done)'],
      ['pop-modes-repeat', 'Modal spell: the same mode again (Mystic Confluence)'],
      ['pop-modes-off', "Modal spell: a mode that can't be chosen, dimmed; Done greyed out"],
      ['dlg-amount', 'Announce X'],
      ['pop-paymana', 'Pay the mana cost'],
      ['game-target', 'Choose a target'],
    ],
  },
  {
    group: 'Questions in the prompt',
    stops: [
      ['game-long', 'A yes / no question'],
      ['pop-vote', 'Council vote'],
      ['hand-choose', 'Choose cards in your hand (discard)'],
    ],
  },
  {
    group: 'Choices',
    stops: [
      ['dlg-color', 'Choose a colour of mana'],
      ['dlg-type', 'Choose a creature type (search)'],
      ['pop-landtype', 'Choose a basic land type'],
      ['pop-cardname', 'Choose a card name (search, card on hover)'],
      ['dlg-dungeon', 'Choose a dungeon'],
      ['pop-replacement', 'Replacement effects: which first (Remember)'],
      ['dlg-pile', 'Choose a pile'],
      ['dlg-multi', 'Divide damage among targets, a player among them (a card on hover)'],
      [
        'pop-multi-many',
        'Divide damage among two players and their creatures (the amounts in a list, by player)',
      ],
      ['pop-manasplit', 'Add mana in any combination of colours'],
      ['pop-counters', 'Distribute +1/+1 counters'],
    ],
  },
  {
    group: 'Choices: the hard cases',
    stops: [
      ['pop-ability-long', 'Abilities with long rules text (cut short, all of it on hover)'],
      ['pop-ability-many', 'Ten abilities to choose from (all of them in a list)'],
      ['pop-choice-optional', 'An optional choice (Cancel)'],
      ['pop-choice-nine', 'Nine options, keys 1 to 9'],
      ['pop-choice-thirteen', 'Thirteen options: one dropdown to type into'],
      ['pop-opponent', 'Choose an opponent'],
      ['pop-amount-any', 'A number with no maximum'],
      ['pop-amount-range', 'A number from 1 to 20'],
      ['pop-combat-damage', 'Assign combat damage among blockers'],
      ['pop-pile-uneven', 'Piles of five and none'],
    ],
  },
  {
    group: 'Choosing cards',
    stops: [
      ['dlg-cards', 'Search your library (required)'],
      ['pop-cards-optional', 'Choose up to two cards (optional)'],
      ['pop-cards-many', 'Search a big library (the side panel scrolls)'],
      ['pop-trigger-order', 'Order your triggered abilities (right-click for always first / last)'],
    ],
  },
  {
    group: 'Zones and cards',
    stops: [
      ['pop-graveyard', "An opponent's graveyard"],
      ['pop-revealed', 'Revealed cards'],
      ['pop-looked', 'Cards you looked at'],
      ['pop-topcard', 'The top of your library, played revealed (Courser of Kruphix)'],
      ['hand-tabs', "Another player's hand you were allowed to see"],
      ['game-stack', 'A deep stack'],
      ['pop-pinned', 'A pinned card preview'],
    ],
  },
  {
    group: 'Menus and confirms',
    stops: [
      ['pop-menu', 'Game menu'],
      ['pop-passto', 'Pass to… menu'],
      ['pop-prefs', 'Preferences'],
      ['pop-concede', 'Concede this game?'],
      ['pop-concede-match', 'Concede the match?'],
    ],
  },
  {
    group: 'Requests and messages',
    stops: [
      ['msg-request', 'Another player asks to see your hand'],
      ['msg-rollback', 'Another player asks to roll back a turn'],
      ['msg-hand-shown', 'Another player lets you see their hand'],
      ['msg-notifications', 'Every kind of notification, sent when you click'],
      ['msg-personal', 'A game message for you alone (in the log)'],
      ['msg-server', 'A server message (in the log)'],
      ['msg-notices', 'Toasts'],
      ['msg-error', 'A game error with its log'],
      ['msg-reconnect', 'Connection lost: reconnect?'],
      ['pop-crash', 'This screen ran into a problem'],
    ],
  },
  {
    group: 'Between and after games',
    stops: [
      ['game-end', 'Game won, the match goes on'],
      ['pop-end-match', 'Match won'],
      ['game-end-lost', 'Match lost'],
      ['deck-sideboard', 'Sideboarding between games'],
    ],
  },
];

export const TOUR_STOPS = MATCH_TOUR.flatMap((g) =>
  g.stops.map(([key, label]) => ({ key, label, group: g.group })),
);

/** a menu's trigger, pressed the way Radix listens for it */
function press(find: () => Element | null | undefined) {
  const timer = window.setTimeout(() => {
    const el = find();
    if (!el) return;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
  }, 400);
  return () => window.clearTimeout(timer);
}

/** opens, for the tour stops that need it, what the fixture's session alone doesn't show */
export function usePreviewPopups(screen: string, session: GameSession | null) {
  useEffect(() => {
    const table = useTable.getState();
    const hand = Object.values(session?.game?.myHand ?? {}) as CardView[];
    const opp = session?.game?.players[1];
    switch (screen) {
      case 'pop-menu':
        return press(() => document.querySelector('[aria-label="Game menu"]'));
      case 'pop-passto':
        return press(() =>
          [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Pass to')),
        );
      case 'pop-prefs':
        openPreferences();
        return () => usePreferencesDialog.setState({ open: false });
      case 'pop-revealed':
      case 'pop-looked':
        // kept until the turn ends in a game; here, gone with the stop
        return () => useTable.getState().syncWindows(() => []);
      // the modes chosen before this choice, as the banner remembers them from your own clicks
      case 'pop-modes':
      case 'pop-modes-done':
      case 'pop-modes-repeat': {
        const picks = {
          'pop-modes': {
            of: "Kolaghan's Command",
            modes: [{ number: 2, text: 'Target player discards a card' }],
          },
          'pop-modes-done': {
            of: 'Collective Brutality',
            modes: [
              {
                number: 1,
                text: 'Target opponent reveals their hand. You choose an instant or sorcery card from it. That player discards that card',
              },
            ],
          },
          'pop-modes-repeat': {
            of: 'Mystic Confluence',
            modes: [
              { number: 3, text: 'Draw a card' },
              { number: 3, text: 'Draw a card' },
            ],
          },
        }[screen];
        useModePicks.setState({ picks });
        return () => useModePicks.setState({ picks: null });
      }
      case 'pop-graveyard':
        if (opp) table.showZone(`graveyard:${opp.playerId}`);
        return;
      case 'pop-topcard': {
        const me = session?.game?.players[0];
        if (me) table.showZone(`library:${me.playerId}`);
        return;
      }
      case 'pop-pinned': {
        const card = hand.find((c) => c.name === 'Craterhoof Behemoth') ?? hand[0];
        if (!card) return;
        const timer = window.setTimeout(() => {
          const anchor = document.querySelector(`[data-object-id="${card.id}"]`);
          useTable.getState().pin(card, { anchor });
        }, 400);
        return () => (window.clearTimeout(timer), useTable.getState().unpin());
      }
    }
  }, [screen, session]);
}
