/**
 * Crisp 32x32 pixel-aligned SVG icon library covering every item ID, attachment,
 * ammo variant, armor, medical item, and HUD trauma status indicator.
 */

const cache = new Map<string, string>();

const wrapSvg = (size: number, body: string, viewBox = '0 0 32 32') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}" shape-rendering="crispEdges">${body}</svg>`;

function drawItemBody(id: string): string {
  switch (id) {
    // --- MELEE ---
    case 'shiv':
      return `<polygon points="5,25 11,19 13,21 7,27" fill="#7a5838"/><rect x="10" y="18" width="4" height="4" transform="rotate(-45 12 20)" fill="#b34d34"/><polygon points="13,17 26,5 27,7 15,19" fill="#9ea8b2"/><polygon points="15,15 26,5 26,6 16,16" fill="#d9e0e6"/>`;
    case 'knife':
      return `<polygon points="5,24 11,18 14,21 8,27" fill="#2a3036"/><rect x="11" y="16" width="2" height="7" transform="rotate(-45 12 19)" fill="#5c6670"/><polygon points="13,17 25,5 27,5 24,11 16,19" fill="#adb8c2"/><line x1="15" y1="16" x2="23" y2="8" stroke="#5c6670" stroke-width="1.5"/>`;
    case 'crowbar':
      return `<path d="M7 26 L21 10 Q25 6 27 9 L25 11 Q23 10 21 12 L9 27 Z" fill="#a8322a"/><polygon points="5,25 8,22 10,24 6,28" fill="#9aa4ad"/><polygon points="24,8 27,9 26,12" fill="#b4bec7"/>`;
    case 'fire_axe':
      return `<line x1="7" y1="27" x2="22" y2="8" stroke="#96663c" stroke-width="3"/><polygon points="17,6 27,8 25,16 17,11" fill="#b53328"/><polygon points="24,8 27,8 25,16 23,15" fill="#cbd4dc"/>`;

    // --- FIREARMS (15 tiers) ---
    case 'zip_gun':
      return `<rect x="7" y="13" width="16" height="4" fill="#6f7882"/><rect x="9" y="12" width="10" height="2" fill="#9ba4ad"/><polygon points="8,17 12,17 10,24 6,24" fill="#705136"/><rect x="13" y="12" width="2" height="6" fill="#c79546"/>`;
    case 'sawed_off':
      return `<rect x="11" y="12" width="17" height="2.5" fill="#5e6770"/><rect x="11" y="15" width="17" height="2.5" fill="#464d54"/><polygon points="4,19 12,14 13,18 6,23" fill="#7c4e2d"/><rect x="12" y="17" width="8" height="2" fill="#6e4426"/>`;
    case 'pistol':
      return `<rect x="7" y="10" width="18" height="4" fill="#3a424a"/><rect x="8" y="11" width="16" height="2" fill="#5b6670"/><rect x="10" y="14" width="10" height="2" fill="#2b3137"/><polygon points="7,15 12,15 10,24 5,24" fill="#7c4529"/>`;
    case 'silenced_pistol':
      return `<rect x="16" y="10" width="13" height="4" fill="#2c333a"/><rect x="6" y="10" width="10" height="4" fill="#424c56"/><polygon points="6,15 11,15 9,24 5,24" fill="#2b3036"/><rect x="18" y="11" width="9" height="1" fill="#5b6670"/>`;
    case 'tt33':
      return `<rect x="6" y="10" width="21" height="4" fill="#4d5761"/><rect x="8" y="11" width="18" height="1.5" fill="#7d8894"/><polygon points="6,14 11,14 9,24 5,24" fill="#2b2623"/><circle cx="8" cy="19" r="1.3" fill="#707a84"/>`;
    case 'pp_kedr':
      return `<rect x="7" y="11" width="17" height="5" fill="#434b54"/><rect x="24" y="12" width="4" height="2" fill="#636d78"/><rect x="15" y="16" width="3" height="9" fill="#2c3238"/><polygon points="7,16 11,16 9,23 6,23" fill="#2e2722"/><line x1="7" y1="11" x2="17" y2="8" stroke="#6c757e" stroke-width="1.5"/>`;
    case 'ppsh41':
      return `<polygon points="2,18 9,14 12,17 4,22" fill="#825130"/><rect x="9" y="12" width="19" height="3.5" fill="#4e5862"/><rect x="18" y="11" width="9" height="3" fill="#65707b"/><circle cx="15" cy="19" r="4.5" fill="#32383e"/><circle cx="15" cy="19" r="2.2" fill="#4c555e"/>`;
    case 'shotgun':
      return `<polygon points="2,18 9,14 11,18 4,22" fill="#70492b"/><rect x="10" y="12" width="19" height="2.5" fill="#56606b"/><rect x="14" y="14.5" width="12" height="2" fill="#3f464e"/><rect x="16" y="14.5" width="6" height="3" fill="#825331"/>`;
    case 'saiga12':
      return `<polygon points="2,17 9,13 9,18 3,21" fill="#2a3036"/><rect x="9" y="12" width="19" height="3.5" fill="#3e464e"/><rect x="17" y="12" width="6" height="3.5" fill="#282d32"/><rect x="15" y="15.5" width="4.5" height="9" transform="rotate(-10 15 15.5)" fill="#2a3036"/>`;
    case 'sks':
      return `<polygon points="2,18 11,14 20,14 20,16 4,22" fill="#8f5a34"/><rect x="11" y="12" width="18" height="2" fill="#5c6670"/><rect x="14" y="15" width="4" height="3" fill="#3c434a"/>`;
    case 'aksu':
      return `<polygon points="3,14 9,13 9,17 3,20" fill="#5e6873" stroke="#394047" stroke-width="1"/><rect x="9" y="12" width="16" height="4" fill="#3d454d"/><rect x="17" y="12" width="5" height="4" fill="#8c5432"/><polygon points="15,16 18,16 20,25 16,25" fill="#b85a2a"/><polygon points="9,16 12,16 10,23 8,23" fill="#4e301d"/>`;
    case 'akm':
      return `<polygon points="1,17 9,13 9,18 2,21" fill="#854f2b"/><rect x="9" y="12" width="19" height="3.5" fill="#3f474f"/><rect x="18" y="12" width="6" height="3.5" fill="#9c5e35"/><polygon points="15,15.5 18,15.5 21,25 17,25" fill="#4f5861"/><polygon points="9,15.5 12,15.5 10,22 7,22" fill="#5c3620"/>`;
    case 'm4a1':
      return `<rect x="2" y="12" width="7" height="5" fill="#333a42"/><rect x="9" y="12" width="18" height="3.5" fill="#434c56"/><rect x="12" y="10" width="6" height="2" fill="#5a6570"/><rect x="18" y="11.5" width="6" height="4" fill="#2c333a"/><rect x="15" y="15.5" width="3.5" height="8" fill="#5a636d"/><polygon points="9,15.5 12,15.5 10,22 7,22" fill="#2c333a"/>`;
    case 'as_val':
      return `<polygon points="2,14 9,13 9,18 3,19" fill="#4e5862"/><rect x="9" y="12" width="8" height="4" fill="#343b42"/><rect x="17" y="11" width="13" height="5" fill="#292f36"/><polygon points="14,16 17,16 18,24 15,24" fill="#5c3448"/><polygon points="9,16 12,16 10,22 8,22" fill="#292f36"/>`;
    case 'svd':
      return `<polygon points="1,16 9,13 9,18 2,20" fill="#704628"/><rect x="9" y="12" width="21" height="2.8" fill="#4a535c"/><rect x="11" y="9" width="8" height="2.5" fill="#2c333a"/><polygon points="14,14.8 17,14.8 18,21 15,21" fill="#3b4248"/><rect x="18" y="12" width="6" height="2.8" fill="#784d2c"/>`;

    // --- AMMO ---
    case 'ammo_zip':
      return `<rect x="8" y="10" width="16" height="14" fill="#5c4734"/><rect x="8" y="10" width="16" height="4" fill="#82654a"/><rect x="11" y="16" width="3" height="6" fill="#d4a246"/><rect x="15" y="16" width="3" height="6" fill="#d4a246"/><rect x="19" y="16" width="3" height="6" fill="#d4a246"/>`;
    case 'ammo_9x18_fmj':
    case 'ammo_9x18_ap':
    case 'ammo_762x25_fmj': {
      const tip = id.includes('_ap') ? '#1c2024' : '#c97b3e';
      const box = id.includes('762') ? '#495944' : '#63533d';
      return `<rect x="7" y="9" width="18" height="15" fill="${box}"/><rect x="7" y="9" width="18" height="4" fill="#8a7454"/><rect x="10" y="16" width="3" height="6" fill="#c79e4e"/><rect x="14.5" y="16" width="3" height="6" fill="#c79e4e"/><rect x="19" y="16" width="3" height="6" fill="#c79e4e"/><rect x="10" y="14" width="3" height="2.5" fill="${tip}"/><rect x="14.5" y="14" width="3" height="2.5" fill="${tip}"/><rect x="19" y="14" width="3" height="2.5" fill="${tip}"/>`;
    }
    case 'ammo_12_buck':
    case 'ammo_12_slug': {
      const shell = id.includes('slug') ? '#4a7a4f' : '#a8342b';
      return `<rect x="7" y="10" width="18" height="14" fill="#463e37"/><rect x="10" y="11" width="4" height="9" fill="${shell}"/><rect x="10" y="19" width="4" height="3" fill="#d4aa48"/><rect x="18" y="11" width="4" height="9" fill="${shell}"/><rect x="18" y="19" width="4" height="3" fill="#d4aa48"/>`;
    }
    case 'ammo_545_fmj':
    case 'ammo_545_ap':
    case 'ammo_762x39_fmj':
    case 'ammo_762x39_bp':
    case 'ammo_556_fmj':
    case 'ammo_9x39_sp6':
    case 'ammo_762x54_lps': {
      const tip = id.includes('_ap') || id.includes('_bp') ? '#191d22' : id.includes('sp6') ? '#3f2847' : id.includes('lps') ? '#cfd8df' : '#cc7f43';
      const box = id.includes('556') ? '#6a6144' : '#3a4b38';
      return `<rect x="6" y="8" width="20" height="16" fill="${box}"/><rect x="6" y="19" width="20" height="5" fill="#2c382a"/><rect x="10" y="14" width="3" height="8" fill="#85917a"/><rect x="15" y="14" width="3" height="8" fill="#85917a"/><rect x="20" y="14" width="3" height="8" fill="#85917a"/><polygon points="10,14 11.5,9 13,14" fill="${tip}"/><polygon points="15,14 16.5,9 18,14" fill="${tip}"/><polygon points="20,14 21.5,9 23,14" fill="${tip}"/>`;
    }

    // --- ATTACHMENTS ---
    case 'mod_suppressor_pistol':
    case 'mod_suppressor_rifle':
      return `<rect x="5" y="13" width="21" height="6" fill="#2f363e"/><rect x="7" y="14" width="17" height="2" fill="#4f5964"/><rect x="24" y="14" width="3" height="4" fill="#6c7885"/>`;
    case 'mod_red_dot':
      return `<rect x="8" y="18" width="16" height="4" fill="#2d343b"/><rect x="10" y="10" width="12" height="8" fill="#3a424b"/><rect x="12" y="12" width="8" height="4" fill="#5e879c"/><circle cx="16" cy="14" r="1.4" fill="#db382c"/>`;
    case 'mod_scope_4x':
      return `<rect x="4" y="12" width="24" height="7" fill="#30373e"/><rect x="10" y="11" width="11" height="9" fill="#47515c"/><circle cx="7" cy="15.5" r="2.2" fill="#6393ab"/><circle cx="25" cy="15.5" r="2.6" fill="#6393ab"/><rect x="13" y="19" width="6" height="3" fill="#24292e"/>`;
    case 'mod_laser_red':
      return `<rect x="7" y="12" width="15" height="8" fill="#434b43"/><rect x="22" y="14" width="3" height="3" fill="#22282d"/><line x1="25" y1="15.5" x2="30" y2="15.5" stroke="#d43f35" stroke-width="2"/><circle cx="25" cy="15.5" r="1.5" fill="#f0685b"/>`;
    case 'mod_taclight':
      return `<rect x="6" y="13" width="15" height="6" fill="#3d454e"/><rect x="20" y="11" width="5" height="10" fill="#5a646e"/><rect x="25" y="12" width="2" height="8" fill="#e8cf79"/>`;
    case 'mod_ext_mag':
      return `<polygon points="12,6 19,6 22,25 14,25" fill="#3a4149"/><polygon points="14,8 18,8 20,23 16,23" fill="#535d68"/><rect x="12" y="23" width="10" height="3" fill="#b86b35"/>`;

    // --- ARMOR / HELMET / MASK / BACKPACK ---
    case 'jacket':
      return `<polygon points="9,7 23,7 27,13 24,25 8,25 5,13" fill="#455059"/><line x1="16" y1="8" x2="16" y2="25" stroke="#2c343b" stroke-width="2"/>`;
    case 'vest':
      return `<polygon points="9,6 23,6 25,13 24,26 8,26 7,13" fill="#4a5943"/><rect x="11" y="12" width="10" height="11" fill="#384532"/><rect x="10" y="18" width="4" height="5" fill="#5b6e52"/><rect x="18" y="18" width="4" height="5" fill="#5b6e52"/>`;
    case 'plate_carrier':
      return `<polygon points="9,5 23,5 26,13 25,26 7,26 6,13" fill="#7d6e52"/><rect x="10" y="9" width="12" height="11" fill="#524835"/><rect x="10" y="20" width="4" height="4" fill="#635742"/><rect x="18" y="20" width="4" height="4" fill="#635742"/>`;
    case 'exo_rig':
      return `<polygon points="8,5 24,5 27,13 25,27 7,27 5,13" fill="#3f4852"/><rect x="10" y="8" width="12" height="14" fill="#2c333b"/><line x1="6" y1="9" x2="6" y2="23" stroke="#9ea8b2" stroke-width="2"/><line x1="26" y1="9" x2="26" y2="23" stroke="#9ea8b2" stroke-width="2"/><rect x="13" y="11" width="6" height="5" fill="#526270"/>`;
    case 'cap_kevlar':
      return `<path d="M7 18 Q7 8 16 8 Q25 8 25 18 Z" fill="#465441"/><rect x="6" y="18" width="21" height="3" fill="#344030"/><line x1="10" y1="12" x2="22" y2="12" stroke="#5d6e56" stroke-width="1.5"/>`;
    case 'helmet_altyn':
      return `<path d="M6 20 Q6 7 16 7 Q26 7 26 20 Z" fill="#4b5447"/><rect x="7" y="14" width="18" height="9" fill="#5c6656"/><rect x="10" y="17" width="12" height="2.5" fill="#1b2024"/>`;
    case 'gas_mask_gp5':
      return `<ellipse cx="16" cy="14" rx="8" ry="9" fill="#6f7572"/><circle cx="12" cy="13" r="2.5" fill="#587b8a"/><circle cx="20" cy="13" r="2.5" fill="#587b8a"/><rect x="13" y="19" width="6" height="6" fill="#43573d"/>`;
    case 'mask_filter':
      return `<rect x="8" y="10" width="16" height="13" rx="2" fill="#42593e"/><rect x="12" y="7" width="8" height="3" fill="#6f7882"/><line x1="8" y1="16" x2="24" y2="16" stroke="#2c3d29" stroke-width="2"/>`;
    case 'pack_scav':
      return `<rect x="8" y="8" width="16" height="17" rx="3" fill="#786145"/><rect x="10" y="15" width="12" height="8" fill="#614d35"/><rect x="12" y="6" width="8" height="2" fill="#4a3b28"/>`;
    case 'pack_raid':
      return `<rect x="7" y="7" width="18" height="19" rx="3" fill="#48573f"/><rect x="9" y="12" width="14" height="10" fill="#394632"/><rect x="10" y="5" width="12" height="3" fill="#5c6e52"/><rect x="11" y="15" width="10" height="2" fill="#2d3627"/>`;
    case 'pack_heavy':
      return `<rect x="6" y="6" width="20" height="20" rx="2" fill="#5c513c"/><rect x="7" y="4" width="18" height="4" fill="#827051"/><rect x="8" y="12" width="16" height="11" fill="#473e2e"/><line x1="11" y1="12" x2="11" y2="23" stroke="#2b261c" stroke-width="2"/><line x1="21" y1="12" x2="21" y2="23" stroke="#2b261c" stroke-width="2"/>`;

    // --- MEDS & FOOD ---
    case 'bandage':
      return `<rect x="7" y="10" width="18" height="13" rx="3" fill="#d4cfc4"/><line x1="11" y1="10" x2="11" y2="23" stroke="#b3aea2" stroke-width="2"/><rect x="15" y="13" width="5" height="7" fill="#c9453c"/>`;
    case 'tourniquet':
      return `<rect x="7" y="11" width="18" height="6" fill="#2d343b"/><rect x="6" y="17" width="14" height="4" fill="#9e3630"/><rect x="19" y="13" width="7" height="3" fill="#b3bec7"/>`;
    case 'splint':
      return `<rect x="10" y="5" width="12" height="22" rx="2" fill="#8f633e"/><rect x="8" y="9" width="16" height="4" fill="#dcd6c8"/><rect x="8" y="19" width="16" height="4" fill="#dcd6c8"/>`;
    case 'medkit':
      return `<rect x="5" y="7" width="22" height="18" rx="2" fill="#c76b2c"/><rect x="14" y="11" width="4" height="10" fill="#efe9dc"/><rect x="11" y="14" width="10" height="4" fill="#efe9dc"/>`;
    case 'stim':
      return `<polygon points="19,5 26,12 13,25 6,18" fill="#5c7b8c"/><polygon points="15,9 22,16 14,24 7,17" fill="#59b26a"/><line x1="5" y1="26" x2="9" y2="22" stroke="#cbd4dc" stroke-width="2"/>`;
    case 'antirad':
      return `<rect x="9" y="6" width="14" height="20" rx="2" fill="#3e4b52"/><rect x="11" y="9" width="10" height="8" fill="#639652"/><rect x="12" y="19" width="8" height="4" fill="#d9a441"/>`;
    case 'canned_food':
      return `<rect x="8" y="8" width="16" height="17" fill="#a6b0b8"/><rect x="8" y="12" width="16" height="8" fill="#b84232"/><ellipse cx="16" cy="8" rx="8" ry="2.5" fill="#cbd4dc"/>`;
    case 'water_flask':
      return `<rect x="13" y="5" width="6" height="4" fill="#464d55"/><ellipse cx="16" cy="18" rx="8" ry="9" fill="#4f664a"/><ellipse cx="16" cy="18" rx="5" ry="6" fill="#40543c"/>`;

    // --- ORDNANCE ---
    case 'flare':
      return `<rect x="12" y="8" width="8" height="18" rx="2" fill="#b8372e"/><rect x="12" y="12" width="8" height="3" fill="#e6cf67"/><circle cx="16" cy="6" r="3" fill="#e87a4a"/>`;
    case 'grenade_frag':
      return `<rect x="13" y="5" width="6" height="4" fill="#6f7882"/><ellipse cx="16" cy="18" rx="7" ry="8" fill="#44543c"/><line x1="10" y1="15" x2="22" y2="15" stroke="#2c3827" stroke-width="1.5"/><line x1="10" y1="20" x2="22" y2="20" stroke="#2c3827" stroke-width="1.5"/><line x1="16" y1="10" x2="16" y2="26" stroke="#2c3827" stroke-width="1.5"/>`;
    case 'grenade_smoke':
      return `<rect x="13" y="5" width="6" height="4" fill="#828d96"/><rect x="10" y="9" width="12" height="17" rx="2" fill="#5e6873"/><rect x="10" y="14" width="12" height="4" fill="#dcd7c9"/>`;
    case 'molotov':
      return `<rect x="13" y="5" width="6" height="6" fill="#4e7a48"/><polygon points="10,12 22,12 23,26 9,26" fill="#4e7a48"/><rect x="10" y="17" width="12" height="8" fill="#d48938"/><path d="M15 5 Q18 1 20 5" fill="#e8a448"/>`;

    // --- KEYS, TOOLS & RESOURCES ---
    case 'lockpick':
      return `<line x1="6" y1="25" x2="24" y2="7" stroke="#adb8c2" stroke-width="2.5"/><polyline points="21,6 25,6 25,10" fill="none" stroke="#cbd4dc" stroke-width="2"/><line x1="9" y1="26" x2="20" y2="15" stroke="#6f7882" stroke-width="2"/>`;
    case 'repair_kit':
      return `<rect x="5" y="10" width="22" height="15" rx="2" fill="#68737d"/><rect x="12" y="7" width="8" height="3" fill="#4a535c"/><rect x="5" y="15" width="22" height="2" fill="#c78c34"/>`;
    case 'battery_cell':
      return `<rect x="7" y="9" width="18" height="16" rx="2" fill="#3a454f"/><rect x="10" y="6" width="4" height="3" fill="#c78c34"/><rect x="18" y="6" width="4" height="3" fill="#cbd4dc"/><rect x="10" y="13" width="12" height="7" fill="#4f6675"/>`;
    case 'fuel_can':
      return `<polygon points="7,9 19,9 24,14 24,26 7,26" fill="#b3392e"/><rect x="12" y="6" width="7" height="3" fill="#82271f"/><line x1="10" y1="14" x2="21" y2="23" stroke="#82271f" stroke-width="2"/><line x1="21" y1="14" x2="10" y2="23" stroke="#82271f" stroke-width="2"/>`;
    case 'keycard_clinic':
    case 'keycard_depot': {
      const col = id === 'keycard_clinic' ? '#589c8a' : '#c78c34';
      return `<rect x="5" y="8" width="22" height="16" rx="2" fill="${col}"/><rect x="8" y="11" width="5" height="4" fill="#e6cf67"/><rect x="5" y="18" width="22" height="3" fill="#232930"/>`;
    }
    case 'scrap':
      return `<circle cx="13" cy="14" r="6" fill="#737e87"/><circle cx="13" cy="14" r="2.5" fill="#24292e"/><rect x="16" y="17" width="10" height="4" transform="rotate(-25 16 17)" fill="#919ca6"/><rect x="17" y="21" width="7" height="3" fill="#5c6670"/>`;
    case 'wood_planks':
      return `<rect x="5" y="9" width="22" height="5" fill="#8c5f3a"/><rect x="6" y="15" width="21" height="5" fill="#754e2e"/><rect x="5" y="21" width="22" height="5" fill="#9c6b42"/>`;
    case 'med_parts':
      return `<rect x="7" y="9" width="9" height="16" rx="2" fill="#8ca8b8"/><rect x="9" y="6" width="5" height="3" fill="#d4cfc4"/><circle cx="21" cy="20" r="4" fill="#d95c4a"/><circle cx="22" cy="12" r="3" fill="#e6cf67"/>`;
    case 'herbs':
      return `<path d="M16 26 L16 12" stroke="#4f8246" stroke-width="2"/><ellipse cx="11" cy="16" rx="5" ry="3" transform="rotate(-30 11 16)" fill="#5c9e50"/><ellipse cx="21" cy="15" rx="5" ry="3" transform="rotate(30 21 15)" fill="#6cb35e"/><ellipse cx="16" cy="9" rx="3" ry="5" fill="#6cb35e"/>`;
    case 'electronics':
      return `<rect x="6" y="7" width="20" height="18" fill="#2d6641"/><rect x="11" y="11" width="10" height="10" fill="#23282e"/><line x1="8" y1="13" x2="11" y2="13" stroke="#d4aa48" stroke-width="1.5"/><line x1="8" y1="18" x2="11" y2="18" stroke="#d4aa48" stroke-width="1.5"/><line x1="21" y1="13" x2="24" y2="13" stroke="#d4aa48" stroke-width="1.5"/><line x1="21" y1="18" x2="24" y2="18" stroke="#d4aa48" stroke-width="1.5"/>`;
    case 'weapon_parts':
      return `<rect x="6" y="13" width="20" height="5" fill="#464f57"/><rect x="10" y="9" width="6" height="4" fill="#636d78"/><rect x="14" y="18" width="9" height="4" fill="#7c8791"/>`;
    case 'intel_folder':
      return `<polygon points="6,8 14,8 16,10 26,10 26,25 6,25" fill="#b39359"/><rect x="10" y="14" width="12" height="3" fill="#a8322a"/><rect x="10" y="19" width="9" height="2" fill="#473c28"/>`;

    default:
      return `<rect x="7" y="7" width="18" height="18" rx="3" fill="#525d69"/><circle cx="16" cy="16" r="4" fill="#9ea8b2"/>`;
  }
}

export function getItemIconSvg(itemId: string, size = 32): string {
  const key = `${itemId}:${size}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = wrapSvg(size, drawItemBody(itemId));
    cache.set(key, hit);
  }
  return hit;
}

function escAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

export function itemIconImg(itemId: string, title = '', className = 'item-icon'): string {
  const size = className.includes('-lg') ? 28 : className.includes('-sm') ? 18 : 22;
  return `<span class="${className}" title="${escAttr(title)}" style="display:inline-flex;align-items:center;justify-content:center;">${getItemIconSvg(itemId, size)}</span>`;
}

export function getStatusBadgeSvg(kind: 'bleed1' | 'bleed2' | 'fracture' | 'rad' | 'painkiller' | 'weight'): string {
  const key = `badge:${kind}`;
  let hit = cache.get(key);
  if (hit) return hit;

  let body = '';
  if (kind === 'bleed1' || kind === 'bleed2') {
    const col = kind === 'bleed2' ? '#d9382e' : '#d97a38';
    body = `<path d="M16 4 C16 4 24 14 24 19 A8 8 0 0 1 8 19 C8 14 16 4 16 4 Z" fill="${col}"/>`;
  } else if (kind === 'fracture') {
    body = `<polygon points="8,7 13,7 16,13 19,7 24,7 24,11 19,16 24,21 24,25 19,25 16,19 13,25 8,25 8,21 13,16 8,11" fill="#d9a441"/>`;
  } else if (kind === 'rad') {
    body = `<circle cx="16" cy="16" r="11" fill="#2b3324" stroke="#75b858" stroke-width="2"/><circle cx="16" cy="16" r="2.5" fill="#75b858"/><path d="M16 12 L12 6 L20 6 Z" fill="#75b858"/><path d="M12 18 L6 21 L9 26 Z" fill="#75b858"/><path d="M20 18 L26 21 L23 26 Z" fill="#75b858"/>`;
  } else if (kind === 'painkiller') {
    body = `<rect x="7" y="11" width="18" height="10" rx="5" fill="#4f99b8"/><rect x="16" y="11" width="9" height="10" rx="5" fill="#eae2cf"/>`;
  } else {
    body = `<polygon points="10,12 22,12 25,25 7,25" fill="#d49a3a"/><path d="M13 12 A3 3 0 0 1 19 12" fill="none" stroke="#d49a3a" stroke-width="2.5"/>`;
  }
  hit = wrapSvg(18, body);
  cache.set(key, hit);
  return hit;
}
