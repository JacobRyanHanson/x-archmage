/**
 * Card links: a card named in server text (the log, chat, prompts, dialog messages) or a choice dialog's card
 * hint shows that card on hover, as the old client's card popups did (MageEditorPane.showCardPopup,
 * PickChoiceDialog.choiceHintShow). The game object comes first, so the popup shows the card as it is now;
 * otherwise the name is looked up (a card, else a plane, else a dungeon).
 *
 * Inside a game the game screen shows the card in its inspector (see CardLinkContext); anywhere else a card
 * image opens beside the link.
 */
import * as RadixTooltip from '@radix-ui/react-tooltip';
import clsx from 'clsx';
import { useContext, useRef, useState, type ReactNode } from 'react';
import type { CardView } from '@/bridge/types';
import { hoverUnderline } from '@/components/ui/classes';
import { CardImage } from './CardImage';
import { CardLinkContext, CardLinksAbove, namedCard, type CardLinkKind } from './cardLinks';
import { useDelayedHover } from './useDelayedHover';

export function CardLink({
  objectId,
  name,
  kind = 'LINK',
  block = false,
  above: aboveProp,
  className,
  children,
}: {
  objectId?: string | null;
  name?: string | null;
  kind?: CardLinkKind;
  /** a block-level wrapper (around a list row) instead of an inline one */
  block?: boolean;
  /** the card shows straight above the link, as over a hand card (a choice's option), not beside the pointer; by
   * default as the links around it do (CardLinksAbove) */
  above?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const host = useContext(CardLinkContext);
  const aroundAbove = useContext(CardLinksAbove);
  const above = aboveProp ?? !!aroundAbove;
  // what the card shows above: the link, or the block the links around it name (CardLinksAbove)
  const anchor = () =>
    !above ? null : aboveProp == null && typeof aroundAbove === 'object' ? aroundAbove.current : self.current;
  const [local, setLocal] = useState<CardView | null>(null);
  const self = useRef<HTMLElement>(null);
  const find = async () => (objectId && host?.find(objectId)) || (name ? await namedCard(name, kind) : null);
  const hover = useDelayedHover<CardView>(
    find,
    (card) => (host ? host.show(card, anchor()) : setLocal(card)),
    () => (host ? host.show(null) : setLocal(null)),
  );

  const Tag = block ? 'div' : 'span';
  const link = (
    <Tag
      ref={self as never}
      data-card-link=""
      onPointerEnter={hover.onPointerEnter}
      onPointerLeave={hover.onPointerLeave}
      // in a game a middle click pins the card's preview, as on a card itself (cardInput.pinHandler)
      onAuxClick={
        host
          ? (event) => {
              if (event.button !== 1) return;
              event.preventDefault();
              const at = anchor();
              void find().then((card) => card && host.pin(card, at));
            }
          : undefined
      }
      className={clsx(
        // underlined from the start, as rules terms are: it says there is a card to see
        !block && clsx('rounded-xs', hoverUnderline),
        className,
      )}
    >
      {children}
    </Tag>
  );
  if (host) return link;
  return (
    <RadixTooltip.Root open={!!local} delayDuration={0}>
      <RadixTooltip.Trigger asChild>{link}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={above ? 'top' : 'right'}
          sideOffset={10}
          collisionPadding={8}
          className="pointer-events-none z-50 animate-fade-in"
        >
          {local ? (
            <CardImage card={local} displayWidth={250} shaped className="w-[250px] shadow-modal" />
          ) : null}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
