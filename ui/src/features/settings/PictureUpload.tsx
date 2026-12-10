/**
 * Your own pictures (customImages) in the Avatar and Table choices: the tile that adds one, and the right-click menu
 * that deletes one (greyed out on the built-in choices). Files are resized and kept in this browser.
 */
import clsx from 'clsx';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { ContextItem, ContextMenu } from '@/components/ui/menu';
import { Spinner, WhyDisabled } from '@/components/ui/primitives';
import { errorMessage } from '@/bridge/client';
import { useApp } from '@/state/app';
import { addPicture, type CustomImageKind } from '@/state/customImages';

/** a failed upload or delete, in the app's message box */
const pictureFailed = (err: unknown) => useApp.getState().showMessage('Picture', errorMessage(err));

/** the file chooser for a picture; the chosen file (if any) goes to `onFile` */
function pickPicture(onFile: (file: File) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) onFile(file);
  };
  input.click();
}

/** a dashed tile, shaped like the choices beside it (`shape`), that uploads a picture of `kind` */
export function AddPictureTile({
  kind,
  onAdded,
  shape,
  label,
}: {
  kind: CustomImageKind;
  onAdded: (id: string) => void;
  shape: string;
  /** the caption under it, as the tiles beside it have; none: only the icon */
  label?: string;
}) {
  const [adding, setAdding] = useState(false);
  const add = () =>
    pickPicture((file) => {
      setAdding(true);
      addPicture(kind, file)
        .then(onAdded)
        .catch(pictureFailed)
        .finally(() => setAdding(false));
    });
  return (
    <WhyDisabled reason="Adding your picture…">
      <button
        type="button"
        onClick={add}
        disabled={adding}
        aria-label="Add picture"
        className="group flex cursor-pointer flex-col items-start gap-1.5 text-left disabled:cursor-wait"
      >
        <span
          className={clsx(
            'grid w-full place-items-center border border-dashed border-line-strong text-fg-muted transition-colors group-hover:border-fg-muted group-hover:text-fg',
            shape,
          )}
        >
          {adding ? <Spinner className="size-4" /> : <ImagePlus className="size-5" aria-hidden />}
        </span>
        {label ? <span className="text-xs text-fg-2">{label}</span> : null}
      </button>
    </WhyDisabled>
  );
}

/** right-click a choice: Delete, for your own pictures only (`onDelete`); the built-in ones show it greyed out */
export function DeleteMenu({
  onDelete,
  children,
}: {
  onDelete?: () => Promise<void>;
  children: ReactElement;
}) {
  return (
    <ContextMenu trigger={children}>
      <ContextItem
        icon={<Trash2 />}
        danger
        disabled={!onDelete}
        reason="Built-in pictures can't be deleted"
        onSelect={() => onDelete?.().catch(pictureFailed)}
      >
        Delete
      </ContextItem>
    </ContextMenu>
  );
}
