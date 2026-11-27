import {
  ITEMS,
  type EquipSlotKey,
  type InventoryArea,
  type InventoryEntry,
} from '../../../protocol';
import { itemIconImg } from '../../render/icons';

export type BaseModalKind =
  | 'none'
  | 'inventory'
  | 'craft'
  | 'modding'
  | 'modules'
  | 'traders'
  | 'zone_map'
  | 'lan_settings';

export interface SelectedSlotState {
  area: InventoryArea;
  slot: number | EquipSlotKey;
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function durPct(entry: InventoryEntry | null): number | null {
  if (!entry) return null;
  const def = ITEMS[entry.itemId];
  if (!def || entry.durability === undefined) return null;
  const maxD =
    def.weapon?.maxDurability ??
    def.armor?.maxDurability ??
    def.helmet?.maxDurability ??
    def.mask?.maxFilterSec ??
    0;
  if (maxD <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((entry.durability / maxD) * 100)));
}

export function renderSlotBtn(
  area: InventoryArea,
  slot: number | EquipSlotKey,
  emptyLabel: string,
  entry: InventoryEntry | null,
  selected: SelectedSlotState | null,
): string {
  const isSel = Boolean(selected && selected.area === area && selected.slot === slot);
  const def = entry ? ITEMS[entry.itemId] : null;
  if (!entry || !def) {
    return `<button class="slot-btn ${isSel ? 'selected' : ''}" data-slot-area="${area}" data-slot-key="${String(slot)}">
      <div class="slot-name" style="color:#4b5563;">${esc(emptyLabel)}</div>
    </button>`;
  }

  let badge = '';
  if (entry.qty > 1) badge = `×${entry.qty}`;
  else if (def.weapon) badge = `${entry.ammoInMag ?? 0}/${def.weapon.magSize}`;
  else if (entry.durability !== undefined && def.category === 'keycard') badge = `×${entry.durability}`;

  const dPct = durPct(entry);
  const durHtml =
    dPct !== null
      ? `<div class="dur-bar"><div class="dur-fill" style="width:${dPct}%;background:${dPct < 30 ? 'var(--danger)' : dPct < 60 ? 'var(--amber)' : 'var(--green)'};"></div></div>`
      : '';

  return `<button class="slot-btn ${isSel ? 'selected' : ''}" data-slot-area="${area}" data-slot-key="${String(slot)}" title="${esc(def.name)} — ${esc(def.description)}">
    <div class="slot-top">
      ${itemIconImg(entry.itemId, def.shortName, 'item-icon-sm')}
      <span class="slot-name">${esc(def.shortName)}</span>
    </div>
    <div class="row" style="justify-content:space-between;width:100%;">
      <span style="font-size:9px;color:var(--muted);">${entry.jammed ? 'КЛИН' : def.weightKg > 0 ? `${(def.weightKg * entry.qty).toFixed(1)}кг` : ''}</span>
      <span class="slot-qty">${esc(badge)}</span>
    </div>
    ${durHtml}
  </button>`;
}

export function formatCostList(cost: { itemId: string; qty: number }[], credits = 0): string {
  const parts = cost.map((c) => {
    const def = ITEMS[c.itemId];
    return `${def?.shortName ?? c.itemId} ×${c.qty}`;
  });
  if (credits > 0) parts.push(`${credits} ₽`);
  return parts.join(' · ') || 'Бесплатно';
}
