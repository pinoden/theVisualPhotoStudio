import Image from "next/image";
import type { ReactNode } from "react";
import { formatCents } from "@/lib/domain/pricing";

/**
 * The rows an add-on or a piece of equipment is chosen in: on the booking screen (`booking/AddonChoice.tsx`) and, for
 * equipment reserved after booking, on the booking's own page (`ReserveEquipment.tsx`). One markup for both, so that
 * the two lists look and read the same.
 */

/** What a row shows of the thing chosen. */
interface RowItem {
  name: string;
  /** Its price in words (`priceWords`). */
  price: string;
  /** Its brand, model and size in one line, or "". */
  specs: string;
  description: string;
  picture: { url: string; width: number; height: number; alt: string } | null;
  /** Whether a row without a picture keeps a picture's place, as equipment's rows do, so that their names line up. */
  blank: boolean;
}

/** "Complimentary" for complimentary equipment, else the price: "each" for a thing taken in a number. */
export function priceWords(item: { category: string | null; priceCents: number }, each: boolean): string {
  return item.category === "complimentary" ? "Complimentary" : `${formatCents(item.priceCents)}${each ? " each" : ""}`;
}

/** The thing's picture, small: the name and price stay the row's first words. */
function RowPicture({ item }: { item: RowItem }) {
  if (item.picture) return <Image className="addon-picture" src={item.picture.url} width={item.picture.width} height={item.picture.height} alt={item.picture.alt} sizes="64px" />;
  return item.blank ? <span className="addon-picture addon-picture-blank" aria-hidden="true" /> : null;
}

/** A thing taken in a number: how many, from none to `most`, and under its name what limits the number. */
export function QuantityRow({
  id,
  field,
  item,
  value,
  most,
  limit,
  onChange,
}: {
  /** The id of the number's field: its label and the text of its limit are tied to it. */
  id: string;
  /** The field's name, in a form that is sent. */
  field?: string;
  item: RowItem;
  value: number;
  most: number;
  limit: ReactNode;
  onChange: (many: number) => void;
}) {
  return (
    <div className="addon-row addon-quantity">
      <select id={id} name={field} className="form-control addon-count" value={value} disabled={most === 0} aria-describedby={`${id}-limit`} onChange={(event) => onChange(Number(event.target.value))}>
        {Array.from({ length: most + 1 }, (_, n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      <RowPicture item={item} />
      <span className="addon-text">
        <span className="addon-head">
          <label htmlFor={id}>
            <strong>{item.name}</strong>
          </label>
          <span className="addon-price">{item.price}</span>
        </span>
        {item.specs && <span className="addon-description addon-specs">{item.specs}</span>}
        {item.description && <span className="addon-description">{item.description}</span>}
        <span className="addon-description" id={`${id}-limit`}>
          {limit}
        </span>
      </span>
    </div>
  );
}

/** A thing taken or not: a tick box, and under its name why it cannot be taken, when it cannot. */
export function TickRow({ item, checked, disabled, taken, onChange }: { item: RowItem; checked: boolean; disabled: boolean; taken: string; onChange: (checked: boolean) => void }) {
  return (
    <label className="addon-row">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <RowPicture item={item} />
      {/* The name and its price on one line, which puts the price under the name when both do not fit; the description below. */}
      <span className="addon-text">
        <span className="addon-head">
          <strong>{item.name}</strong>
          <span className="addon-price">{item.price}</span>
        </span>
        {item.specs && <span className="addon-description addon-specs">{item.specs}</span>}
        {item.description && <span className="addon-description">{item.description}</span>}
        {taken && <span className="addon-description addon-taken">{taken}</span>}
      </span>
    </label>
  );
}
