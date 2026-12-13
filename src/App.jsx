import { useState, useRef, useCallback, useEffect, useMemo, createContext, useContext } from "react";
import { createClient } from "@supabase/supabase-js";

// ── Supabase (cloud data layer) ───────────────────────────────────────────────
const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);
const isPriaboraKey = k => k.startsWith("priabora-") || k.startsWith("elem-note-") || k.startsWith("elem-override-");

// ── Fonts & global styles ─────────────────────────────────────────────────────
const GlobalStyles = () => (
  <>
    <link href="https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,500;0,600;0,700;1,500&family=IBM+Plex+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
    <style>{`
      *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; overflow-wrap: break-word; word-break: break-word; }
      html, body { height: 100%; overflow: hidden; background: #07090f; }
      #root { height: 100%; }
      ::-webkit-scrollbar { width: 6px; height: 8px; }
      ::-webkit-scrollbar-track { background: #0d1017; }
      ::-webkit-scrollbar-thumb { background: #2a3045; border-radius: 10px; }
      ::-webkit-scrollbar-thumb:hover { background: #3a4260; }
      @keyframes fadeUp   { from{opacity:0;transform:translateY(10px)} to{opacity:1;transform:none} }
      @keyframes slideIn  { from{transform:translateX(-100%)} to{transform:translateX(0)} }
      @keyframes slideUp  { from{transform:translateY(100%);opacity:0} to{transform:translateY(0);opacity:1} }
      @keyframes fadeIn   { from{opacity:0} to{opacity:1} }
      @keyframes pulse    { 0%,100%{opacity:1} 50%{opacity:0.3} }
      @keyframes ymFlow   { to{stroke-dashoffset:-24} }
      .ym-flow   { animation: ymFlow 1.1s linear infinite; }
      @media (prefers-reduced-motion: reduce) { .ym-flow { animation: none; } }
      .fade-up   { animation: fadeUp  0.28s ease both; }
      .fade-up-1 { animation: fadeUp  0.28s 0.05s ease both; }
      .fade-up-2 { animation: fadeUp  0.28s 0.10s ease both; }
      .slide-in  { animation: slideIn 0.25s ease both; }
      .slide-up  { animation: slideUp 0.3s ease both; }
      .fade-in   { animation: fadeIn  0.2s ease both; }
      .hover-row:hover { background: #ffffff05 !important; }
      input[data-script-mode="sup"], textarea[data-script-mode="sup"] { border-color: #3b82f6 !important; box-shadow: 0 0 0 1px #3b82f688 !important; }
      input[data-script-mode="sub"], textarea[data-script-mode="sub"] { border-color: #f472b6 !important; box-shadow: 0 0 0 1px #f472b688 !important; }
      textarea:focus, input:focus { outline: none; }
      button { cursor: pointer; -webkit-tap-highlight-color: transparent; }
      /* Mobile safe area */
      .safe-bottom { padding-bottom: env(safe-area-inset-bottom, 0px); }
    `}</style>
  </>
);

// ── Palette ───────────────────────────────────────────────────────────────────
const C = {
  bg:"#07090f", surface:"#0c0f18", panel:"#10141f",
  border:"#1a1f2e", borderHi:"#2a3045",
  text:"#d8dce8", muted:"#5a6278", faint:"#23283a",
  blue:"#3b82f6", green:"#34d399", pink:"#f472b6",
  yellow:"#fbbf24", orange:"#fb923c", purple:"#a78bfa", teal:"#2dd4bf",
  red:"#f87171",
};
const CAT_COLOR = { Compound:C.green, Reaction:C.blue, Mechanism:C.pink, Concept:C.yellow, Reagent:C.orange };
const DEFAULT_CATEGORIES = [
  {id:"Compound",label:"Compound",color:C.green},
  {id:"Reaction",label:"Reaction",color:C.blue},
  {id:"Mechanism",label:"Mechanism",color:C.pink},
  {id:"Concept",label:"Concept",color:C.yellow},
  {id:"Reagent",label:"Reagent",color:C.orange},
];
const CAT_PALETTE = [C.blue,C.green,C.pink,C.yellow,C.orange,C.purple,C.teal,C.red,"#818cf8","#f97316"];
// Property fields shown for DB entries categorised as "Compound" — mirrors the Periodic
// Table's Props tab pattern, but stored on the entry itself as entry.properties.
const COMPOUND_PROPERTY_FIELDS = [
  ["formula","Molecular Formula"],
  ["molarMass","Molar Mass (g/mol)"],
  ["meltingPoint","Melting Pt (°C)"],
  ["boilingPoint","Boiling Pt (°C)"],
  ["density","Density (g/cm³)"],
  ["state","State at RT"],
  ["solubility","Solubility"],
  ["appearance","Appearance"],
];
const catColor=(id,categories)=> (categories||DEFAULT_CATEGORIES).find(c=>c.id===id)?.color || CAT_COLOR[id] || C.blue;
const getEntryCats=e=> (e.categories&&e.categories.length) ? e.categories : (e.category?[e.category]:[]);
const getEntrySubs=e=> e.subcategories||[];

// ── DB entry fields ───────────────────────────────────────────────────────────
// The shared list of fields a DB entry can show (stored under "priabora-db-fields",
// like categories). kind "prop" = a box in the Properties grid, value in
// entry.properties[id]. kind "section" = a titled text block; the two built-ins live
// on the entry itself (entry.history / entry.generalInfo), custom ones in
// entry.sections[id]. "standard" fields are switched on by default.
const DEFAULT_DB_FIELDS = [
  ...COMPOUND_PROPERTY_FIELDS.map(([id,label])=>({id,label,kind:"prop",standard:true})),
  {id:"history",label:"History",kind:"section",standard:true,color:C.yellow,placeholder:"Historical background, discovery, notable events…"},
  {id:"generalInfo",label:"General Info",kind:"section",standard:true,color:C.pink,placeholder:"General overview, interesting facts…"},
];
const BUILTIN_SECTIONS = ["history","generalInfo"];
const newFieldId=()=>`custom-${Date.now()}`;
// Which fields an entry shows. entry.fields is either an array of field ids (picked by
// hand), "standard" (follows whatever is currently standard, so changing the standard
// set updates it), or missing — entries made before this existed, which keep their old
// layout: standard sections, plus standard properties only on Compounds.
function entryFieldIds(e,defs){
  if(Array.isArray(e.fields))return e.fields;
  const std=defs.filter(f=>f.standard);
  if(e.fields==="standard")return std.map(f=>f.id);
  return std.filter(f=>f.kind==="section"||getEntryCats(e).includes("Compound")).map(f=>f.id);
}
const entryFields=(e,defs,kind)=>{const ids=entryFieldIds(e,defs);return defs.filter(f=>f.kind===kind&&ids.includes(f.id));};
const getSectionText=(e,id)=>BUILTIN_SECTIONS.includes(id)?(e[id]||""):(e.sections?.[id]||"");
const sectionPatch=(e,id,v)=>BUILTIN_SECTIONS.includes(id)?{[id]:v}:{sections:{...(e.sections||{}),[id]:v}};
// Text of the sections an entry currently shows (hidden ones keep their text but
// don't count for element pills / link suggestions).
const visibleSectionTexts=(e,defs)=>entryFields(e,defs,"section").map(f=>getSectionText(e,f.id));

// ── Periodic Table element fields ─────────────────────────────────────────────
// Same idea as the DB fields, stored under "priabora-pt-fields". Values live in each
// element's elem-override-{n} under the field's id; override.fields (array of ids)
// is set only when an element has been customised, otherwise it follows the
// standard set. `tab` = which panel tab the field sits on; `render` picks the
// special display some built-ins use (plain text otherwise).
const DEFAULT_PT_FIELDS = [
  ...[["config","Config"],["meltingPoint","Melting Pt (C)"],["boilingPoint","Boiling Pt (C)"],["electronegativity","Electronegativity"],["atomicRadius","Atomic Radius (pm)"],["ionisationEnergy","Ionisation Energy (KJ mol-1)"],["discoveredBy","Discovered"],["discoveredYear","Year"]]
    .map(([id,label])=>({id,label,kind:"prop",tab:"info",standard:true})),
  {id:"oxidationStates",label:"Oxidation States",kind:"section",tab:"info",standard:true,render:"pills"},
  {id:"uses",label:"Uses",kind:"section",tab:"info",standard:true,render:"uses",color:C.teal},
  {id:"chemistryNotes",label:"Chemistry Overview",kind:"section",tab:"chem",standard:true,placeholder:"Click to add chemistry notes…"},
  {id:"commonCompounds",label:"Common Compounds",kind:"section",tab:"chem",standard:true,render:"compounds",color:C.green},
  {id:"group",label:"Group",kind:"section",tab:"chem",standard:true,render:"group"},
  {id:"history",label:"History",kind:"section",tab:"chem",standard:true,color:C.yellow},
  {id:"generalInfo",label:"General Info",kind:"section",tab:"chem",standard:true,color:C.pink},
];
const PT_FIELD_GROUPS=[{label:"Properties",kind:"prop",tab:"info"},{label:"Props tab sections",kind:"section",tab:"info"},{label:"Chem tab sections",kind:"section",tab:"chem"}];
const mono  = "'Georgia', serif";
const serif = "'Lora', serif";

// ── Admin identity ─────────────────────────────────────────────────────────
// Whoever types ADMIN_LOGIN (case-insensitive) into the name prompt below gets
// admin privileges, and appears everywhere (attribution, locks, activity log,
// sidebar) as ADMIN_DISPLAY so the login itself is never shown. Nobody else can
// use ADMIN_DISPLAY as their name. This is a client-side-only soft check, not
// real authentication: fine for a small trusted group, not a security boundary.
const ADMIN_LOGIN = "getafix";
const ADMIN_DISPLAY = "marcus brody";
// Shown only to the admin, once, right after they type ADMIN_LOGIN at the name prompt.
const ADMIN_WELCOME = "This will make you happy Max, make sure it's written in stone";

// ── Sub/superscript typing shortcuts ──────────────────────────────────────────
// Ctrl/Cmd+Shift+= toggles superscript-typing mode; Ctrl/Cmd+Shift+- toggles subscript.
// With text selected, the same shortcut converts the selection instead of toggling a mode.
// Mode lives on the DOM node itself (data-script-mode), not React state, so this works on
// any number of fields — including ones rendered in a loop, like data table cells — without
// extra component state or breaking the rules of hooks.
const SUP_MAP = {
  "0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹",
  "+":"⁺","-":"⁻","=":"⁼","(":"⁽",")":"⁾",
  "a":"ᵃ","b":"ᵇ","c":"ᶜ","d":"ᵈ","e":"ᵉ","f":"ᶠ","g":"ᵍ","h":"ʰ","i":"ⁱ","j":"ʲ","k":"ᵏ","l":"ˡ","m":"ᵐ","n":"ⁿ","o":"ᵒ","p":"ᵖ","r":"ʳ","s":"ˢ","t":"ᵗ","u":"ᵘ","v":"ᵛ","w":"ʷ","x":"ˣ","y":"ʸ","z":"ᶻ",
  "A":"ᴬ","B":"ᴮ","D":"ᴰ","E":"ᴱ","G":"ᴳ","H":"ᴴ","I":"ᴵ","J":"ᴶ","K":"ᴷ","L":"ᴸ","M":"ᴹ","N":"ᴺ","O":"ᴼ","P":"ᴾ","R":"ᴿ","T":"ᵀ","U":"ᵁ","V":"ⱽ","W":"ᵂ",
};
const SUB_MAP = {
  "0":"₀","1":"₁","2":"₂","3":"₃","4":"₄","5":"₅","6":"₆","7":"₇","8":"₈","9":"₉",
  "+":"₊","-":"₋","=":"₌","(":"₍",")":"₎",
  "a":"ₐ","e":"ₑ","h":"ₕ","i":"ᵢ","j":"ⱼ","k":"ₖ","l":"ₗ","m":"ₘ","n":"ₙ","o":"ₒ","p":"ₚ","r":"ᵣ","s":"ₛ","t":"ₜ","u":"ᵤ","v":"ᵥ","x":"ₓ",
};
// Returns true if it handled the keystroke (caller should stop further processing).
function handleScriptKeyDown(e, value, onChange) {
  const el = e.target;
  if (typeof el.selectionStart !== "number") return false;
  const modKey = e.ctrlKey || e.metaKey;
  const isSupToggle = modKey && e.shiftKey && (e.key === "=" || e.key === "+");
  const isSubToggle = modKey && e.shiftKey && (e.key === "-" || e.key === "_");
  if (isSupToggle || isSubToggle) {
    e.preventDefault();
    const map = isSupToggle ? SUP_MAP : SUB_MAP;
    const targetMode = isSupToggle ? "sup" : "sub";
    const start = el.selectionStart, end = el.selectionEnd;
    if (start !== end) {
      const selected = value.slice(start, end);
      const converted = [...selected].map(ch => map[ch] || map[ch.toLowerCase()] || ch).join("");
      const newValue = value.slice(0, start) + converted + value.slice(end);
      onChange({ target: { value: newValue } });
      requestAnimationFrame(() => { try { el.selectionStart = start; el.selectionEnd = start + converted.length; } catch {} });
    } else {
      if (el.dataset.scriptMode === targetMode) delete el.dataset.scriptMode;
      else el.dataset.scriptMode = targetMode;
    }
    return true;
  }
  if (e.key === "Escape" && el.dataset.scriptMode) {
    delete el.dataset.scriptMode;
    return true;
  }
  const mode = el.dataset.scriptMode;
  if (mode && e.key.length === 1 && !modKey && !e.altKey) {
    const map = mode === "sup" ? SUP_MAP : SUB_MAP;
    const mapped = map[e.key] || map[e.key.toLowerCase()] || e.key;
    e.preventDefault();
    const start = el.selectionStart, end = el.selectionEnd;
    const newValue = value.slice(0, start) + mapped + value.slice(end);
    onChange({ target: { value: newValue } });
    const pos = start + mapped.length;
    requestAnimationFrame(() => { try { el.selectionStart = el.selectionEnd = pos; } catch {} });
    return true;
  }
  return false;
}

// ── Breakpoint hook ───────────────────────────────────────────────────────────
function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const fn = () => setMobile(window.innerWidth < 768);
    window.addEventListener("resize", fn);
    return () => window.removeEventListener("resize", fn);
  }, []);
  return mobile;
}

// ── Local user identity ───────────────────────────────────────────────────────
// The name someone types in on first visit. Deliberately local-only (browser
// localStorage), never synced to Supabase — it's just a tag for attribution
// ("added by ___", "locked by ___"), not a real account system.
function useUsername() {
  const [username, setUsernameState] = useState(() => {
    try { return localStorage.getItem("priabora-username") || ""; } catch { return ""; }
  });
  const setUsername = useCallback(name => {
    try { localStorage.setItem("priabora-username", name); } catch {}
    setUsernameState(name);
  }, []);
  return [username, setUsername];
}

// ── Element category colours ──────────────────────────────────────────────────
const ELEM_CAT = {
  "alkali metal":"#ef4444","alkaline earth metal":"#f97316","transition metal":"#3b82f6",
  "post-transition metal":"#6366f1","metalloid":"#8b5cf6","nonmetal":"#22c55e",
  "halogen":"#06b6d4","noble gas":"#ec4899","lanthanide":"#f59e0b","actinide":"#84cc16",
};
const ELEM_CAT_LABELS = {
  "alkali metal":"Alkali Metal","alkaline earth metal":"Alkaline Earth","transition metal":"Transition Metal",
  "post-transition metal":"Post-transition","metalloid":"Metalloid","nonmetal":"Nonmetal",
  "halogen":"Halogen","noble gas":"Noble Gas","lanthanide":"Lanthanide","actinide":"Actinide",
};

// ── All 118 elements ──────────────────────────────────────────────────────────
const ELEMENTS = [
  {n:1,sym:"H",name:"Hydrogen",cat:"nonmetal",mass:1.008,period:1,group:1},
  {n:2,sym:"He",name:"Helium",cat:"noble gas",mass:4.003,period:1,group:18},
  {n:3,sym:"Li",name:"Lithium",cat:"alkali metal",mass:6.941,period:2,group:1},
  {n:4,sym:"Be",name:"Beryllium",cat:"alkaline earth metal",mass:9.012,period:2,group:2},
  {n:5,sym:"B",name:"Boron",cat:"metalloid",mass:10.811,period:2,group:13},
  {n:6,sym:"C",name:"Carbon",cat:"nonmetal",mass:12.011,period:2,group:14},
  {n:7,sym:"N",name:"Nitrogen",cat:"nonmetal",mass:14.007,period:2,group:15},
  {n:8,sym:"O",name:"Oxygen",cat:"nonmetal",mass:15.999,period:2,group:16},
  {n:9,sym:"F",name:"Fluorine",cat:"halogen",mass:18.998,period:2,group:17},
  {n:10,sym:"Ne",name:"Neon",cat:"noble gas",mass:20.180,period:2,group:18},
  {n:11,sym:"Na",name:"Sodium",cat:"alkali metal",mass:22.990,period:3,group:1},
  {n:12,sym:"Mg",name:"Magnesium",cat:"alkaline earth metal",mass:24.305,period:3,group:2},
  {n:13,sym:"Al",name:"Aluminium",cat:"post-transition metal",mass:26.982,period:3,group:13},
  {n:14,sym:"Si",name:"Silicon",cat:"metalloid",mass:28.086,period:3,group:14},
  {n:15,sym:"P",name:"Phosphorus",cat:"nonmetal",mass:30.974,period:3,group:15},
  {n:16,sym:"S",name:"Sulfur",cat:"nonmetal",mass:32.065,period:3,group:16},
  {n:17,sym:"Cl",name:"Chlorine",cat:"halogen",mass:35.453,period:3,group:17},
  {n:18,sym:"Ar",name:"Argon",cat:"noble gas",mass:39.948,period:3,group:18},
  {n:19,sym:"K",name:"Potassium",cat:"alkali metal",mass:39.098,period:4,group:1},
  {n:20,sym:"Ca",name:"Calcium",cat:"alkaline earth metal",mass:40.078,period:4,group:2},
  {n:21,sym:"Sc",name:"Scandium",cat:"transition metal",mass:44.956,period:4,group:3},
  {n:22,sym:"Ti",name:"Titanium",cat:"transition metal",mass:47.867,period:4,group:4},
  {n:23,sym:"V",name:"Vanadium",cat:"transition metal",mass:50.942,period:4,group:5},
  {n:24,sym:"Cr",name:"Chromium",cat:"transition metal",mass:51.996,period:4,group:6},
  {n:25,sym:"Mn",name:"Manganese",cat:"transition metal",mass:54.938,period:4,group:7},
  {n:26,sym:"Fe",name:"Iron",cat:"transition metal",mass:55.845,period:4,group:8},
  {n:27,sym:"Co",name:"Cobalt",cat:"transition metal",mass:58.933,period:4,group:9},
  {n:28,sym:"Ni",name:"Nickel",cat:"transition metal",mass:58.693,period:4,group:10},
  {n:29,sym:"Cu",name:"Copper",cat:"transition metal",mass:63.546,period:4,group:11},
  {n:30,sym:"Zn",name:"Zinc",cat:"transition metal",mass:65.38,period:4,group:12},
  {n:31,sym:"Ga",name:"Gallium",cat:"post-transition metal",mass:69.723,period:4,group:13},
  {n:32,sym:"Ge",name:"Germanium",cat:"metalloid",mass:72.630,period:4,group:14},
  {n:33,sym:"As",name:"Arsenic",cat:"metalloid",mass:74.922,period:4,group:15},
  {n:34,sym:"Se",name:"Selenium",cat:"nonmetal",mass:78.971,period:4,group:16},
  {n:35,sym:"Br",name:"Bromine",cat:"halogen",mass:79.904,period:4,group:17},
  {n:36,sym:"Kr",name:"Krypton",cat:"noble gas",mass:83.798,period:4,group:18},
  {n:37,sym:"Rb",name:"Rubidium",cat:"alkali metal",mass:85.468,period:5,group:1},
  {n:38,sym:"Sr",name:"Strontium",cat:"alkaline earth metal",mass:87.620,period:5,group:2},
  {n:39,sym:"Y",name:"Yttrium",cat:"transition metal",mass:88.906,period:5,group:3},
  {n:40,sym:"Zr",name:"Zirconium",cat:"transition metal",mass:91.224,period:5,group:4},
  {n:41,sym:"Nb",name:"Niobium",cat:"transition metal",mass:92.906,period:5,group:5},
  {n:42,sym:"Mo",name:"Molybdenum",cat:"transition metal",mass:95.960,period:5,group:6},
  {n:43,sym:"Tc",name:"Technetium",cat:"transition metal",mass:98,period:5,group:7},
  {n:44,sym:"Ru",name:"Ruthenium",cat:"transition metal",mass:101.07,period:5,group:8},
  {n:45,sym:"Rh",name:"Rhodium",cat:"transition metal",mass:102.906,period:5,group:9},
  {n:46,sym:"Pd",name:"Palladium",cat:"transition metal",mass:106.42,period:5,group:10},
  {n:47,sym:"Ag",name:"Silver",cat:"transition metal",mass:107.868,period:5,group:11},
  {n:48,sym:"Cd",name:"Cadmium",cat:"transition metal",mass:112.414,period:5,group:12},
  {n:49,sym:"In",name:"Indium",cat:"post-transition metal",mass:114.818,period:5,group:13},
  {n:50,sym:"Sn",name:"Tin",cat:"post-transition metal",mass:118.710,period:5,group:14},
  {n:51,sym:"Sb",name:"Antimony",cat:"metalloid",mass:121.760,period:5,group:15},
  {n:52,sym:"Te",name:"Tellurium",cat:"metalloid",mass:127.60,period:5,group:16},
  {n:53,sym:"I",name:"Iodine",cat:"halogen",mass:126.904,period:5,group:17},
  {n:54,sym:"Xe",name:"Xenon",cat:"noble gas",mass:131.293,period:5,group:18},
  {n:55,sym:"Cs",name:"Caesium",cat:"alkali metal",mass:132.905,period:6,group:1},
  {n:56,sym:"Ba",name:"Barium",cat:"alkaline earth metal",mass:137.327,period:6,group:2},
  {n:57,sym:"La",name:"Lanthanum",cat:"lanthanide",mass:138.905,period:6,group:3},
  {n:58,sym:"Ce",name:"Cerium",cat:"lanthanide",mass:140.116,period:8,group:4},
  {n:59,sym:"Pr",name:"Praseodymium",cat:"lanthanide",mass:140.908,period:8,group:5},
  {n:60,sym:"Nd",name:"Neodymium",cat:"lanthanide",mass:144.242,period:8,group:6},
  {n:61,sym:"Pm",name:"Promethium",cat:"lanthanide",mass:145,period:8,group:7},
  {n:62,sym:"Sm",name:"Samarium",cat:"lanthanide",mass:150.36,period:8,group:8},
  {n:63,sym:"Eu",name:"Europium",cat:"lanthanide",mass:151.964,period:8,group:9},
  {n:64,sym:"Gd",name:"Gadolinium",cat:"lanthanide",mass:157.25,period:8,group:10},
  {n:65,sym:"Tb",name:"Terbium",cat:"lanthanide",mass:158.925,period:8,group:11},
  {n:66,sym:"Dy",name:"Dysprosium",cat:"lanthanide",mass:162.500,period:8,group:12},
  {n:67,sym:"Ho",name:"Holmium",cat:"lanthanide",mass:164.930,period:8,group:13},
  {n:68,sym:"Er",name:"Erbium",cat:"lanthanide",mass:167.259,period:8,group:14},
  {n:69,sym:"Tm",name:"Thulium",cat:"lanthanide",mass:168.934,period:8,group:15},
  {n:70,sym:"Yb",name:"Ytterbium",cat:"lanthanide",mass:173.045,period:8,group:16},
  {n:71,sym:"Lu",name:"Lutetium",cat:"lanthanide",mass:174.967,period:8,group:17},
  {n:72,sym:"Hf",name:"Hafnium",cat:"transition metal",mass:178.49,period:6,group:4},
  {n:73,sym:"Ta",name:"Tantalum",cat:"transition metal",mass:180.948,period:6,group:5},
  {n:74,sym:"W",name:"Tungsten",cat:"transition metal",mass:183.84,period:6,group:6},
  {n:75,sym:"Re",name:"Rhenium",cat:"transition metal",mass:186.207,period:6,group:7},
  {n:76,sym:"Os",name:"Osmium",cat:"transition metal",mass:190.23,period:6,group:8},
  {n:77,sym:"Ir",name:"Iridium",cat:"transition metal",mass:192.217,period:6,group:9},
  {n:78,sym:"Pt",name:"Platinum",cat:"transition metal",mass:195.084,period:6,group:10},
  {n:79,sym:"Au",name:"Gold",cat:"transition metal",mass:196.967,period:6,group:11},
  {n:80,sym:"Hg",name:"Mercury",cat:"transition metal",mass:200.592,period:6,group:12},
  {n:81,sym:"Tl",name:"Thallium",cat:"post-transition metal",mass:204.383,period:6,group:13},
  {n:82,sym:"Pb",name:"Lead",cat:"post-transition metal",mass:207.2,period:6,group:14},
  {n:83,sym:"Bi",name:"Bismuth",cat:"post-transition metal",mass:208.980,period:6,group:15},
  {n:84,sym:"Po",name:"Polonium",cat:"post-transition metal",mass:209,period:6,group:16},
  {n:85,sym:"At",name:"Astatine",cat:"halogen",mass:210,period:6,group:17},
  {n:86,sym:"Rn",name:"Radon",cat:"noble gas",mass:222,period:6,group:18},
  {n:87,sym:"Fr",name:"Francium",cat:"alkali metal",mass:223,period:7,group:1},
  {n:88,sym:"Ra",name:"Radium",cat:"alkaline earth metal",mass:226,period:7,group:2},
  {n:89,sym:"Ac",name:"Actinium",cat:"actinide",mass:227,period:7,group:3},
  {n:90,sym:"Th",name:"Thorium",cat:"actinide",mass:232.038,period:9,group:4},
  {n:91,sym:"Pa",name:"Protactinium",cat:"actinide",mass:231.036,period:9,group:5},
  {n:92,sym:"U",name:"Uranium",cat:"actinide",mass:238.029,period:9,group:6},
  {n:93,sym:"Np",name:"Neptunium",cat:"actinide",mass:237,period:9,group:7},
  {n:94,sym:"Pu",name:"Plutonium",cat:"actinide",mass:244,period:9,group:8},
  {n:95,sym:"Am",name:"Americium",cat:"actinide",mass:243,period:9,group:9},
  {n:96,sym:"Cm",name:"Curium",cat:"actinide",mass:247,period:9,group:10},
  {n:97,sym:"Bk",name:"Berkelium",cat:"actinide",mass:247,period:9,group:11},
  {n:98,sym:"Cf",name:"Californium",cat:"actinide",mass:251,period:9,group:12},
  {n:99,sym:"Es",name:"Einsteinium",cat:"actinide",mass:252,period:9,group:13},
  {n:100,sym:"Fm",name:"Fermium",cat:"actinide",mass:257,period:9,group:14},
  {n:101,sym:"Md",name:"Mendelevium",cat:"actinide",mass:258,period:9,group:15},
  {n:102,sym:"No",name:"Nobelium",cat:"actinide",mass:259,period:9,group:16},
  {n:103,sym:"Lr",name:"Lawrencium",cat:"actinide",mass:266,period:9,group:17},
  {n:104,sym:"Rf",name:"Rutherfordium",cat:"transition metal",mass:267,period:7,group:4},
  {n:105,sym:"Db",name:"Dubnium",cat:"transition metal",mass:268,period:7,group:5},
  {n:106,sym:"Sg",name:"Seaborgium",cat:"transition metal",mass:271,period:7,group:6},
  {n:107,sym:"Bh",name:"Bohrium",cat:"transition metal",mass:272,period:7,group:7},
  {n:108,sym:"Hs",name:"Hassium",cat:"transition metal",mass:270,period:7,group:8},
  {n:109,sym:"Mt",name:"Meitnerium",cat:"transition metal",mass:278,period:7,group:9},
  {n:110,sym:"Ds",name:"Darmstadtium",cat:"transition metal",mass:281,period:7,group:10},
  {n:111,sym:"Rg",name:"Roentgenium",cat:"transition metal",mass:282,period:7,group:11},
  {n:112,sym:"Cn",name:"Copernicium",cat:"transition metal",mass:285,period:7,group:12},
  {n:113,sym:"Nh",name:"Nihonium",cat:"post-transition metal",mass:286,period:7,group:13},
  {n:114,sym:"Fl",name:"Flerovium",cat:"post-transition metal",mass:289,period:7,group:14},
  {n:115,sym:"Mc",name:"Moscovium",cat:"post-transition metal",mass:290,period:7,group:15},
  {n:116,sym:"Lv",name:"Livermorium",cat:"post-transition metal",mass:293,period:7,group:16},
  {n:117,sym:"Ts",name:"Tennessine",cat:"halogen",mass:294,period:7,group:17},
  {n:118,sym:"Og",name:"Oganesson",cat:"noble gas",mass:294,period:7,group:18},
];
const EGRID = {};
ELEMENTS.forEach(e => { if(!EGRID[e.period]) EGRID[e.period]={}; EGRID[e.period][e.group]=e; });
// Van der Waals radii in pm, keyed by atomic number, copied unchanged from PubChem's
// periodic table file (AtomicRadius column). PubChem has no value for elements 100–118.
// Reference data for the Atomic Radii view only; separate from the editable atomicRadius field.
const ATOMIC_RADII_PM = {1:120,2:140,3:182,4:153,5:192,6:170,7:155,8:152,9:135,10:154,11:227,12:173,13:184,14:210,15:180,16:180,17:175,18:188,19:275,20:231,21:211,22:187,23:179,24:189,25:197,26:194,27:192,28:163,29:140,30:139,31:187,32:211,33:185,34:190,35:183,36:202,37:303,38:249,39:219,40:186,41:207,42:209,43:209,44:207,45:195,46:202,47:172,48:158,49:193,50:217,51:206,52:206,53:198,54:216,55:343,56:268,57:240,58:235,59:239,60:229,61:236,62:229,63:233,64:237,65:221,66:229,67:216,68:235,69:227,70:242,71:221,72:212,73:217,74:210,75:217,76:216,77:202,78:209,79:166,80:209,81:196,82:202,83:207,84:197,85:202,86:220,87:348,88:283,89:260,90:237,91:243,92:240,93:221,94:243,95:244,96:245,97:244,98:245,99:245};
// First ionisation energies in eV, keyed by atomic number, copied unchanged from PubChem's
// periodic table file (IonizationEnergy column). PubChem has no value for elements 103–118.
const IONISATION_ENERGY_EV = {1:13.598,2:24.587,3:5.392,4:9.323,5:8.298,6:11.26,7:14.534,8:13.618,9:17.423,10:21.565,11:5.139,12:7.646,13:5.986,14:8.152,15:10.487,16:10.36,17:12.968,18:15.76,19:4.341,20:6.113,21:6.561,22:6.828,23:6.746,24:6.767,25:7.434,26:7.902,27:7.881,28:7.64,29:7.726,30:9.394,31:5.999,32:7.9,33:9.815,34:9.752,35:11.814,36:14,37:4.177,38:5.695,39:6.217,40:6.634,41:6.759,42:7.092,43:7.28,44:7.361,45:7.459,46:8.337,47:7.576,48:8.994,49:5.786,50:7.344,51:8.64,52:9.01,53:10.451,54:12.13,55:3.894,56:5.212,57:5.577,58:5.539,59:5.464,60:5.525,61:5.55,62:5.644,63:5.67,64:6.15,65:5.864,66:5.939,67:6.022,68:6.108,69:6.184,70:6.254,71:5.426,72:6.825,73:7.89,74:7.98,75:7.88,76:8.7,77:9.1,78:9,79:9.226,80:10.438,81:6.108,82:7.417,83:7.289,84:8.417,85:9.5,86:10.745,87:3.9,88:5.279,89:5.17,90:6.08,91:5.89,92:6.194,93:6.266,94:6.06,95:5.993,96:6.02,97:6.23,98:6.3,99:6.42,100:6.5,101:6.58,102:6.65};
const EV_TO_KJ_PER_MOL = 96.485;
// Sphere views for the Periodic Table: each shows one value per element, drawn to scale.
// areaScale makes sphere area (not width) proportional to the value, for values with a wide range.
const tableView = (label,unit,values,caption,areaScale=false) => ({label,unit,values,caption,areaScale,max:Math.max(...Object.values(values))});
const TABLE_VIEWS = {
  radii: tableView("Atomic Radii","pm",ATOMIC_RADII_PM,"Spheres to scale: van der Waals radius in pm (PubChem). A dash means PubChem has no value."),
  ionisation: tableView("Ionisation Energy","kJ mol⁻¹",Object.fromEntries(Object.entries(IONISATION_ENERGY_EV).map(([n,ev])=>[n,Math.round(ev*EV_TO_KJ_PER_MOL)])),"Sphere area is to scale: first ionisation energy in kJ mol⁻¹, converted from PubChem's eV values. A dash means PubChem has no value.",true),
};

// Finds which items in a list (DB entries / Reports / Notebook entries) are textually
// mentioned by name/title in arbitrary text — same word-bounded matching as element
// detection. excludeId lets an entry skip matching itself when scanning its own list.
// DB entries also match on their "aka" names (item.aliases).
function entriesMentionedIn(list, nameKey, excludeId, ...parts) {
  const combined = parts.filter(Boolean).join(" \n ");
  if (!combined || !list) return [];
  return list.filter(item => {
    if (excludeId != null && item.id === excludeId) return false;
    const labels = [item[nameKey], ...(item.aliases||[]).filter(a=>a.trim().length>=MIN_ALIAS_MATCH)].filter(l=>l&&l.trim());
    return labels.some(label => new RegExp(`\\b${_escRe(label.trim())}\\b`, "i").test(combined));
  });
}

// ── Other names ("aka") ───────────────────────────────────────────────────────
// DB entries keep theirs on the entry (entry.aliases). Element ones are keyed by
// element number in one "priabora-elem-aliases" value, owned by App and shared
// through this context so every module's name matching sees the same list.
// The context also carries element links ("priabora-elem-links"), keyed by element
// number: {db:[ids], reports:[ids], notes:[ids], elements:[ns], ignored:["db:12",…]}
// — kept here rather than in elem-override-{n} so DB entries can see them too.
const ElementsContext = createContext({aliases:{},setAliases:()=>{},links:{},setLinks:()=>{}});
const MIN_ALIAS_MATCH = 3; // shorter aka names are too likely to false-match in text
const normName = s => s.trim().replace(/\s+/g," ").toLowerCase();
const entryNames = e => [e.name,...(e.aliases||[])].filter(n=>n&&n.trim());
const elementAliases = (el,aliases) => (aliases||{})[el.n]||[];

// ── Text scanned for mentions, per entry type ─────────────────────────────────
const dbTexts = (e,defs) => [e.name,(e.aliases||[]).join(" \n "),e.summary,...visibleSectionTexts(e,defs),(e.tags||[]).join(" ")];
const reportTexts = r => [r.title,r.method,r.results,r.discussion,r.conclusion,(r.tags||[]).join(" ")];
const noteTexts = n => [n.title,n.content,(n.tags||[]).join(" ")];
const uniq = a => [...new Set(a)];

// Finds which periodic-table elements are mentioned in arbitrary text (name or symbol),
// using the same word-bounded logic as ElementPanel's own linking (avoids false positives
// like "Li" inside "nucleophilic", but still catches formula-style text like "LiCl").
const _escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
// `aliases` = the element aka names from ElementsContext.
function elementsMentionedIn(aliases, ...parts) {
  const combined = parts.filter(Boolean).join(" \n ");
  if (!combined) return [];
  return ELEMENTS.filter(el => {
    const names = [el.name, ...elementAliases(el,aliases).filter(a=>a.trim().length>=MIN_ALIAS_MATCH)];
    const symRe = new RegExp(`(?<![A-Za-z])${_escRe(el.sym)}(?![a-z])`);
    return names.some(n => new RegExp(`\\b${_escRe(n.trim())}\\b`, "i").test(combined)) || symRe.test(combined);
  });
}

// ── Save status (global, shown via SaveIndicator in the top bar) ─────────────
let _saveStatus = "idle"; // idle | saving | saved | error
let _saveListeners = [];
function setSaveStatus(s) { _saveStatus = s; _saveListeners.forEach(fn => fn(s)); }
function useSaveStatus() {
  const [status, setStatus] = useState(_saveStatus);
  useEffect(() => {
    const fn = s => setStatus(s);
    _saveListeners.push(fn);
    return () => { _saveListeners = _saveListeners.filter(l => l !== fn); };
  }, []);
  return status;
}
let _idleTimer = null;
function scheduleIdle() { clearTimeout(_idleTimer); _idleTimer = setTimeout(() => setSaveStatus("idle"), 2000); }

// ── Storage: per-item collections ─────────────────────────────────────────────
// For arrays of entries (DB entries, reports, notes, spectra) — each item gets
// its own row in `priabora_items` (keyed by collection + the item's own id),
// instead of the whole array being one giant row. Editing or deleting one
// entry now only touches that entry's row, not every entry in the module.
// The exposed API matches useLS exactly (same [items, setItems] shape, same
// functional-update support) so every existing call site works unchanged.
function useCloudCollection(collection, seed) {
  const lsKey = `priabora-${collection}`;
  const [items, setItemsState] = useState(() => {
    try { const s=localStorage.getItem(lsKey); return s?JSON.parse(s):seed; } catch { return seed; }
  });
  const prevRef = useRef(items);
  const dirtyRef = useRef(false);

  useEffect(() => {
    dirtyRef.current = false;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.from("priabora_items").select("item_id, value").eq("collection", collection);
        if (cancelled || dirtyRef.current) return;
        if (error) throw error;
        if (data && data.length > 0) {
          const sorted = data.map(r => r.value).sort((a,b) => String(b.id).localeCompare(String(a.id), undefined, {numeric:true}));
          prevRef.current = sorted;
          setItemsState(sorted);
          try { localStorage.setItem(lsKey, JSON.stringify(sorted)); } catch {}
        } else {
          let local = seed;
          try { const s = localStorage.getItem(lsKey); if (s) local = JSON.parse(s); } catch {}
          prevRef.current = local;
          if (local.length) {
            const rows = local.map(item => ({ collection, item_id: String(item.id), value: item }));
            const { error: upErr } = await supabase.from("priabora_items").upsert(rows);
            if (upErr) throw upErr;
          }
        }
      } catch (e) {
        console.error("Supabase load failed for collection", collection, e);
        if (!cancelled) setSaveStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [collection]);

  const syncDiff = useCallback(async (prevArr, nextArr) => {
    const prevIds = new Set(prevArr.map(i => String(i.id)));
    const nextIds = new Set(nextArr.map(i => String(i.id)));
    const upserts = nextArr.filter(item => {
      const prevItem = prevArr.find(p => String(p.id) === String(item.id));
      return !prevItem || JSON.stringify(prevItem) !== JSON.stringify(item);
    }).map(item => ({ collection, item_id: String(item.id), value: item, updated_at: new Date().toISOString() }));
    const deletes = [...prevIds].filter(id => !nextIds.has(id));
    if (!upserts.length && !deletes.length) return;
    setSaveStatus("saving");
    try {
      if (upserts.length) { const { error } = await supabase.from("priabora_items").upsert(upserts); if (error) throw error; }
      if (deletes.length) { const { error } = await supabase.from("priabora_items").delete().eq("collection", collection).in("item_id", deletes); if (error) throw error; }
      setSaveStatus("saved"); scheduleIdle();
    } catch (e) {
      console.error("Supabase save failed for collection", collection, e);
      setSaveStatus("error");
    }
  }, [collection]);

  const setItems = useCallback(v => {
    dirtyRef.current = true;
    setItemsState(prev => {
      const next = typeof v==="function"?v(prev):v;
      try { localStorage.setItem(lsKey, JSON.stringify(next)); } catch {}
      syncDiff(prevRef.current, next);
      prevRef.current = next;
      return next;
    });
  }, [lsKey, syncDiff]);

  return [items, setItems];
}

// ── Ymula Tree storage ────────────────────────────────────────────────────────
// Same pattern as useCloudCollection (localStorage cache, Supabase as the source of
// truth, the dirtyRef race guard, diff-only saves), but in its own table,
// priabora_ymula, keyed by (kind, item_id). Kept as a separate copy so the hook every
// other module relies on is untouched. YMULA_KEYS maps the cache keys back to kinds
// for backup import.
const YMULA_KEYS = { "priabora-ymula-formulas":"formula", "priabora-ymula-quantities":"quantity", "priabora-ymula-routes":"route" };
const YMULA_LS = { formula:"priabora-ymula-formulas", quantity:"priabora-ymula-quantities", route:"priabora-ymula-routes" };
function useYmulaCollection(kind) {
  const lsKey = YMULA_LS[kind];
  const [items, setItemsState] = useState(() => {
    try { const s=localStorage.getItem(lsKey); return s?JSON.parse(s):[]; } catch { return []; }
  });
  const prevRef = useRef(items);
  const dirtyRef = useRef(false);

  useEffect(() => {
    dirtyRef.current = false;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.from("priabora_ymula").select("item_id, value").eq("kind", kind);
        if (cancelled || dirtyRef.current) return;
        if (error) throw error;
        if (data && data.length > 0) {
          const sorted = data.map(r => r.value).sort((a,b) => String(b.id).localeCompare(String(a.id), undefined, {numeric:true}));
          prevRef.current = sorted;
          setItemsState(sorted);
          try { localStorage.setItem(lsKey, JSON.stringify(sorted)); } catch {}
        } else {
          let local = [];
          try { const s = localStorage.getItem(lsKey); if (s) local = JSON.parse(s); } catch {}
          prevRef.current = local;
          if (local.length) {
            const rows = local.map(item => ({ kind, item_id: String(item.id), value: item }));
            const { error: upErr } = await supabase.from("priabora_ymula").upsert(rows);
            if (upErr) throw upErr;
          }
        }
      } catch (e) {
        console.error("Supabase load failed for Ymula", kind, e);
        if (!cancelled) setSaveStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [kind, lsKey]);

  const syncDiff = useCallback(async (prevArr, nextArr) => {
    const prevIds = new Set(prevArr.map(i => String(i.id)));
    const nextIds = new Set(nextArr.map(i => String(i.id)));
    const upserts = nextArr.filter(item => {
      const prevItem = prevArr.find(p => String(p.id) === String(item.id));
      return !prevItem || JSON.stringify(prevItem) !== JSON.stringify(item);
    }).map(item => ({ kind, item_id: String(item.id), value: item, updated_at: new Date().toISOString() }));
    const deletes = [...prevIds].filter(id => !nextIds.has(id));
    if (!upserts.length && !deletes.length) return;
    setSaveStatus("saving");
    try {
      if (upserts.length) { const { error } = await supabase.from("priabora_ymula").upsert(upserts); if (error) throw error; }
      if (deletes.length) { const { error } = await supabase.from("priabora_ymula").delete().eq("kind", kind).in("item_id", deletes); if (error) throw error; }
      setSaveStatus("saved"); scheduleIdle();
    } catch (e) {
      console.error("Supabase save failed for Ymula", kind, e);
      setSaveStatus("error");
    }
  }, [kind]);

  const setItems = useCallback(v => {
    dirtyRef.current = true;
    setItemsState(prev => {
      const next = typeof v==="function"?v(prev):v;
      try { localStorage.setItem(lsKey, JSON.stringify(next)); } catch {}
      syncDiff(prevRef.current, next);
      prevRef.current = next;
      return next;
    });
  }, [lsKey, syncDiff]);

  return [items, setItems];
}

// ── Storage ───────────────────────────────────────────────────────────────────
// Cloud-backed via Supabase (table `priabora_data`, one row per key), with
// localStorage kept as an instant local cache so the UI never waits on the
// network to render. On first mount for a key: if Supabase already has a row,
// that's the source of truth and overwrites the local cache; if not, whatever
// is currently in localStorage (or the default) is pushed up as a one-time
// migration, so nothing typed before this existed gets lost.
function useLS(key, init) {
  const [val, setVal] = useState(() => {
    try { const s=localStorage.getItem(key); return s?JSON.parse(s):init; } catch { return init; }
  });
  const dirtyRef = useRef(false);

  useEffect(() => {
    dirtyRef.current = false;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.from("priabora_data").select("value").eq("key", key).maybeSingle();
        if (cancelled || dirtyRef.current) return;
        if (error) throw error;
        if (data) {
          const incomingIsEmpty = data.value && typeof data.value === "object" && !Array.isArray(data.value) && Object.keys(data.value).length === 0;
          let localHasContent = false;
          try { const s = localStorage.getItem(key); if (s) { const parsed = JSON.parse(s); localHasContent = parsed && typeof parsed === "object" && Object.keys(parsed).length > 0; } } catch {}
          if (incomingIsEmpty && localHasContent) {
            const localVal = JSON.parse(localStorage.getItem(key));
            supabase.from("priabora_data").upsert({ key, value: localVal }).then(({error})=>{ if(error) console.error("Repair upsert failed for", key, error); });
          } else {
            setVal(data.value);
            try { localStorage.setItem(key, JSON.stringify(data.value)); } catch {}
          }
        } else {
          let local = init;
          try { const s = localStorage.getItem(key); if (s) local = JSON.parse(s); } catch {}
          const { error: upErr } = await supabase.from("priabora_data").upsert({ key, value: local });
          if (upErr) throw upErr;
        }
      } catch (e) {
        console.error("Supabase load failed for", key, e);
        if (!cancelled) setSaveStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [key]);

  const set = useCallback(v => {
    dirtyRef.current = true;
    setVal(prev => {
      const next = typeof v==="function"?v(prev):v;
      try { localStorage.setItem(key,JSON.stringify(next)); } catch {}
      setSaveStatus("saving");
      supabase.from("priabora_data").upsert({ key, value: next, updated_at: new Date().toISOString() })
        .then(({ error }) => {
          if (error) { console.error("Supabase save failed for", key, error); setSaveStatus("error"); }
          else { setSaveStatus("saved"); scheduleIdle(); }
        })
        .catch(e => { console.error("Supabase save failed for", key, e); setSaveStatus("error"); });
      return next;
    });
  }, [key]);

  return [val, set];
}

// ── Text annotations ("select a word/sentence, add a note") ──────────────────
// Shared across the group (same trust model as the rest of the app — no
// per-user privacy layer). Loaded once into memory; every module that renders
// annotatable text reads/writes this same list via entry_type + entry_id + field.
function useAnnotations() {
  const [items, setItemsState] = useState(() => {
    try { const s = localStorage.getItem("priabora-annotations"); return s ? JSON.parse(s) : []; } catch { return []; }
  });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.from("priabora_annotations").select("*").order("created_at", { ascending: true });
        if (cancelled) return;
        if (error) throw error;
        setItemsState(data || []);
        try { localStorage.setItem("priabora-annotations", JSON.stringify(data || [])); } catch {}
      } catch (e) { console.error("Annotations load failed", e); }
    })();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => { try { localStorage.setItem("priabora-annotations", JSON.stringify(items)); } catch {} }, [items]);

  const add = useCallback(async (a) => {
    const tempId = "tmp-" + Date.now() + Math.random();
    const temp = { ...a, id: tempId, created_at: new Date().toISOString() };
    setItemsState(p => [...p, temp]);
    try {
      const { data, error } = await supabase.from("priabora_annotations")
        .insert({ entry_type: a.entry_type, entry_id: a.entry_id, field: a.field, match_text: a.match_text, note: a.note, username: a.username })
        .select().single();
      if (error) throw error;
      setItemsState(p => p.map(x => x.id === tempId ? data : x));
    } catch (e) { console.error("Annotation save failed", e); }
  }, []);

  const remove = useCallback(async (id) => {
    setItemsState(p => p.filter(x => x.id !== id));
    try { const { error } = await supabase.from("priabora_annotations").delete().eq("id", id); if (error) throw error; }
    catch (e) { console.error("Annotation delete failed", e); }
  }, []);

  return [items, add, remove];
}
// Splits `text` into plain/annotated segments given the annotations relevant to
// one field. Longest match_text wins on overlap; repeats of the same phrase are
// matched to separate occurrences where possible.
function buildAnnotatedSegments(text, anns) {
  if (!text || !anns || anns.length === 0) return [{ text, ann: null }];
  const sorted = [...anns].sort((a, b) => (b.match_text || "").length - (a.match_text || "").length);
  const consumed = [];
  const overlaps = (s, e) => consumed.some(([cs, ce]) => s < ce && e > cs);
  const ranges = [];
  for (const ann of sorted) {
    if (!ann.match_text) continue;
    let idx = 0;
    while (true) {
      const found = text.indexOf(ann.match_text, idx);
      if (found === -1) break;
      const end = found + ann.match_text.length;
      if (!overlaps(found, end)) { ranges.push({ start: found, end, ann }); consumed.push([found, end]); }
      idx = found + 1;
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const segments = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start > cursor) segments.push({ text: text.slice(cursor, r.start), ann: null });
    segments.push({ text: text.slice(r.start, r.end), ann: r.ann });
    cursor = r.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), ann: null });
  return segments;
}

// ── Backup: export / import all Priabora data as a single JSON file ──────────
async function exportAllData() {
  const out = {};
  for (let i=0; i<localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isPriaboraKey(k)) { try { out[k] = JSON.parse(localStorage.getItem(k)); } catch {} }
  }
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `priabora-backup-${new Date().toISOString().split("T")[0]}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
const COLLECTION_KEYS = { "priabora-db":"db", "priabora-reports":"reports", "priabora-notes":"notes", "priabora-spectra-meta":"spectra-meta", "priabora-resources":"resources" };
async function importAllData(file) {
  if (!window.confirm("This will overwrite your current Priabora data with the contents of this backup file. Continue?")) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const dataRows = [];
    const itemRows = [];
    const ymulaRows = [];
    for (const [k, v] of Object.entries(data)) {
      if (!isPriaboraKey(k)) continue;
      try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
      // Ymula Tree data goes back to its own table, never into priabora_data.
      const ymulaKind = YMULA_KEYS[k];
      if (ymulaKind) {
        if (Array.isArray(v)) v.forEach(item => { if (item && item.id != null) ymulaRows.push({ kind: ymulaKind, item_id: String(item.id), value: item, updated_at: new Date().toISOString() }); });
        continue;
      }
      const collection = COLLECTION_KEYS[k];
      if (collection && Array.isArray(v)) {
        v.forEach(item => { if (item && item.id != null) itemRows.push({ collection, item_id: String(item.id), value: item, updated_at: new Date().toISOString() }); });
      } else {
        dataRows.push({ key: k, value: v, updated_at: new Date().toISOString() });
      }
    }
    if (dataRows.length) { const { error } = await supabase.from("priabora_data").upsert(dataRows); if (error) throw error; }
    if (itemRows.length) { const { error } = await supabase.from("priabora_items").upsert(itemRows); if (error) throw error; }
    if (ymulaRows.length) { const { error } = await supabase.from("priabora_ymula").upsert(ymulaRows); if (error) throw error; }
    window.location.reload();
  } catch (e) {
    console.error("Import failed", e);
    window.alert("Import failed — the file may not be a valid Priabora backup.");
  }
}

// ── API ───────────────────────────────────────────────────────────────────────
async function callClaude(system, messages, max_tokens=1000) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({model:"claude-sonnet-4-20250514", max_tokens, system, messages}),
  });
  const d = await r.json();
  if(d.error) throw new Error(d.error.message);
  return d.content?.map(b=>b.text||"").join("")||"";
}
function parseJSON(t) { return JSON.parse(t.replace(/```json|```/g,"").trim()); }

// ── Admin activity log ────────────────────────────────────────────────────────
// Every add/edit/delete/lock/unlock across DB, Reports, Notebook and the
// Periodic Table gets written here (table: priabora_activity_log — see setup
// note). Fire-and-forget: never blocks the UI, never throws into a caller.
async function logActivity(module, action, label, username) {
  try {
    const { error } = await supabase.from("priabora_activity_log").insert({
      username: username || "", module, action, entry_label: label || "",
    });
    if (error) console.error("Activity log failed", error);
  } catch (e) { console.error("Activity log failed", e); }
}
// Fetches activity rows newer than `sinceISO` (or everything, capped, if null —
// i.e. the very first time the admin loads the app after this feature exists).
async function fetchNewActivity(sinceISO) {
  try {
    let q = supabase.from("priabora_activity_log").select("*").order("created_at", { ascending: false }).limit(200);
    if (sinceISO) q = q.gt("created_at", sinceISO);
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  } catch (e) { console.error("Activity fetch failed", e); return []; }
}
async function getAdminLastSeen() {
  try {
    const { data, error } = await supabase.from("priabora_data").select("value").eq("key", "priabora-admin-lastseen").maybeSingle();
    if (error) throw error;
    return data?.value?.ts || null;
  } catch (e) { console.error("Admin last-seen fetch failed", e); return null; }
}
async function setAdminLastSeen(ts) {
  try {
    const { error } = await supabase.from("priabora_data").upsert({ key: "priabora-admin-lastseen", value: { ts }, updated_at: new Date().toISOString() });
    if (error) throw error;
  } catch (e) { console.error("Admin last-seen save failed", e); }
}
const toBase64 = f => new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result.split(",")[1]);r.onerror=rej;r.readAsDataURL(f);});
const toText   = f => new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsText(f);});
function resizeImageFile(file,maxDim=1000,quality=0.75){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>{
      const img=new window.Image();
      img.onload=()=>{
        let {width,height}=img;
        if(width>height){ if(width>maxDim){height=Math.round(height*maxDim/width);width=maxDim;} }
        else{ if(height>maxDim){width=Math.round(width*maxDim/height);height=maxDim;} }
        const canvas=document.createElement("canvas");
        canvas.width=width;canvas.height=height;
        const ctx=canvas.getContext("2d");
        ctx.drawImage(img,0,0,width,height);
        resolve(canvas.toDataURL("image/jpeg",quality));
      };
      img.onerror=reject;
      img.src=reader.result;
    };
    reader.onerror=reject;
    reader.readAsDataURL(file);
  });
}
function fileKind(f){const n=f.name.toLowerCase();if(/\.(jpg|jpeg|png|webp|gif)$/.test(n))return"image";if(/\.pdf$/.test(n))return"pdf";if(/\.(xlsx|xls)$/.test(n))return"xlsx";if(/\.csv$/.test(n))return"csv";return"unknown";}
function imgMime(f){const n=f.name.toLowerCase();if(n.endsWith(".png"))return"image/png";if(n.endsWith(".webp"))return"image/webp";return"image/jpeg";}

// ── Seeds ─────────────────────────────────────────────────────────────────────
const SEED_DB=[
  {id:1,name:"Sodium Chloride",category:"Compound",summary:"Ionic compound of Na⁺ and Cl⁻. mp 801°C. Classic ionic bonding example.",tags:["ionic","electrolyte","sodium","chlorine"],date:"2024-01-01"},
  {id:2,name:"SN2 Mechanism",category:"Mechanism",summary:"Bimolecular nucleophilic substitution. Backside attack, inversion of stereochemistry.",tags:["nucleophilic","substitution","organic"],date:"2024-01-02"},
];
const SEED_NOTES=[{id:1,title:"Acid-Base Titration Lab",date:"2024-01-15",tags:["titration","acid-base","sodium"],content:"Titration of unknown HCl with 0.1M NaOH. Endpoint at 23.4mL. [HCl] = 0.117M.",aiSummary:null}];
const SEED_REPORTS=[{id:1,title:"Recrystallisation of Aspirin",date:"2024-02-01",tags:["organic","purification","carbon"],method:"Dissolved crude aspirin in minimum hot ethanol. Added warm distilled water until cloudy. Cooled slowly on ice. Filtered under vacuum.",dataTable:[["Sample","Mass (g)","MP (°C)"],["Crude","2.14","118-124"],["Recrystallised","1.89","133-135"]],results:"Recovery: 88.3%. MP now close to literature value.",discussion:"Broadened MP of crude sample indicates impurities. Recrystallisation narrowed and raised the MP.",conclusion:"Recrystallisation successfully purified the aspirin sample.",linkedSpectra:[],linkedDbIds:[],aiSummary:null}];

// ── Shared UI ─────────────────────────────────────────────────────────────────
function Pill({label,color,small}){return <span style={{display:"inline-block",padding:small?"2px 7px":"3px 9px",borderRadius:3,fontSize:small?10:11,fontFamily:mono,fontWeight:500,background:color+"1a",color,border:`1px solid ${color}35`,letterSpacing:"0.04em",whiteSpace:"nowrap"}}>{label}</span>;}
// Shows the periodic-table elements detected in an entry's text, each clickable through to
// that element's panel on the Periodic Table. Used by DB / Reports / Notebook detail views.
function ElementMentionPills({elements,onNavigate}){
  if(!elements||elements.length===0)return null;
  return (
    <div>
      <SLabel accent={C.blue}>Elements Mentioned</SLabel>
      <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
        {elements.map(el=>{
          const col=ELEM_CAT[el.cat]||C.blue;
          return (
            <button key={el.n} onClick={()=>onNavigate&&onNavigate("table",{id:el.n})}
              style={{display:"flex",alignItems:"center",gap:6,background:col+"14",border:`1px solid ${col}40`,borderRadius:5,padding:"6px 10px",fontFamily:mono,fontSize:11,transition:"all 0.12s"}}
              onMouseEnter={e=>e.currentTarget.style.background=col+"25"} onMouseLeave={e=>e.currentTarget.style.background=col+"14"}>
              <span style={{color:col,fontWeight:700,fontFamily:serif,fontSize:12}}>{el.sym}</span>
              <span style={{color:C.muted}}>{el.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
// Splits a module title into a white "first part" and orange "second part", matching the
// Priabora logo treatment. Multi-word titles: first half of the words white, rest orange.
// Single-word titles: split by letter count so the orange portion is the majority half.
function splitTitleColor(text){
  const words=(text||"").trim().split(" ");
  if(words.length>1){
    const mid=Math.ceil(words.length/2);
    return {white:words.slice(0,mid).join(" "),orange:words.slice(mid).join(" "),joiner:" "};
  }
  const n=(text||"").length;
  const whiteLen=Math.floor(n/2);
  return {white:(text||"").slice(0,whiteLen),orange:(text||"").slice(whiteLen),joiner:""};
}
// Faint "aka …" line under an entry's title: the first couple of other names, the
// rest behind "+N more" so long synonym lists don't clutter the panel.
function AkaLine({names,show=2}){
  const [open,setOpen]=useState(false);
  if(!names?.length)return null;
  return (
    <div style={{fontFamily:mono,fontSize:11,color:C.muted,lineHeight:1.6,marginTop:-8}}>
      <span style={{color:C.faint,fontStyle:"italic"}}>aka </span>{(open?names:names.slice(0,show)).join(" · ")}
      {names.length>show&&<button onClick={()=>setOpen(o=>!o)} style={{background:"none",border:"none",color:C.faint,fontFamily:mono,fontSize:11,padding:0,marginLeft:6,borderBottom:`1px dashed ${C.border}`}}>{open?"less":`+${names.length-show} more`}</button>}
    </div>
  );
}
function TwoToneTitle({text,style}){
  const {white,orange,joiner}=splitTitleColor(text);
  return <span style={style}>{white&&<span style={{color:C.text}}>{white}</span>}{joiner}<span style={{color:C.orange}}>{orange}</span></span>;
}
// Editable properties grid for DB entries categorised as "Compound" — same visual
// pattern as ElementPanel's Props tab (2-col grid of surface cards, click-to-edit).
function CompoundPropsGrid({fields,properties,onSave,readOnly}){
  if(!fields.length)return null;
  return (
    <div>
      <SLabel accent={C.blue}>Properties</SLabel>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:7}}>
        {fields.map(({id:key,label})=>(
          <div key={key} style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:6,padding:"8px 10px"}}>
            <div style={{fontFamily:mono,fontSize:8,color:C.muted,textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:2}}>{label}</div>
            <EditableText value={(properties||{})[key]||""} onSave={v=>onSave(key,v)} placeholder="—" readOnly={readOnly} style={{fontFamily:mono,fontSize:11,color:C.text,fontWeight:500}}/>
          </div>
        ))}
      </div>
    </div>
  );
}
// Small red pill shown on a locked entry — visible to everyone, not just admins.
// Deliberately doesn't name who locked it (keeps the admin's identity private).
function LockBadge({lockedBy,small}){
  if(!lockedBy) return null;
  return <Pill label="🔒 Locked" color={C.red} small={small}/>;
}
// Admin-only lock/unlock toggle, shown in an entry's detail view.
function LockToggleBtn({locked,onToggle}){
  return <Btn onClick={onToggle} accent={locked?C.green:C.red} small outlined>{locked?"🔓 Unlock entry":"🔒 Lock entry"}</Btn>;
}

// ── Completion status (DB entries & Notebook) ─────────────────────────────────
// Three states, assigned when editing an entry, shown as a glanceable pill
// (icon + label, not colour-only) on both the list row and the detail view.
// Defaults to "in-progress" for any entry that predates this feature.
const STATUS_META = {
  "in-progress": { label:"In Progress", color:C.blue,   icon:"◐" },
  "complete":    { label:"Complete",    color:C.green,  icon:"●" },
  "on-hold":     { label:"On Hold",     color:C.orange, icon:"⏸" },
};
const STATUS_ORDER = ["in-progress","complete","on-hold"];
// Two-digit hex alpha appended to a colour to vary the DB entry's category-colour
// bar by completion level — no separate badge, just how "solid" the bar reads.
const STATUS_OPACITY = { "on-hold":"40", "in-progress":"80", "complete":"ff" };
// Whole-card background tint (category colour) by status — On Hold barely
// tinted, Complete solidly tinted. Hover bumps one tier up from the base.
const STATUS_BG_ALPHA    = { "on-hold":"0a", "in-progress":"12", "complete":"20" };
const STATUS_HOVER_ALPHA = { "on-hold":"10", "in-progress":"18", "complete":"25" };
// Which of the top/right/bottom sides also carry the accent as status
// progresses — left is handled separately below and is always on.
const STATUS_SIDES = {
  "complete":    { top:true,  right:true,  bottom:true },
  "in-progress": { top:true,  right:false, bottom:false },
  "on-hold":     { top:false, right:false, bottom:true },
};
function statusBorderStyle(status,col){
  const sides = STATUS_SIDES[status] || STATUS_SIDES["in-progress"];
  const on = `3px solid ${col}`, off = `1px solid ${C.border}`;
  return { borderLeft:on, borderTop:sides.top?on:off, borderRight:sides.right?on:off, borderBottom:sides.bottom?on:off };
}
function StatusPill({status,small}){
  const m = STATUS_META[status] || STATUS_META["in-progress"];
  return <Pill label={`${m.icon} ${m.label}`} color={m.color} small={small}/>;
}
// Row of tappable options for assigning status while editing — same shape as
// the category/subcategory ChipPicker buttons, one always active.
function StatusPicker({status,onChange}){
  const current = status || "in-progress";
  return (
    <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
      {STATUS_ORDER.map(s=>{
        const m=STATUS_META[s]; const active=current===s;
        return (
          <button key={s} onClick={()=>onChange(s)} style={{display:"flex",alignItems:"center",gap:6,background:active?m.color+"25":C.surface,border:`1px solid ${active?m.color+"66":C.border}`,borderRadius:5,color:active?m.color:C.muted,padding:"7px 11px",fontFamily:mono,fontSize:11,fontWeight:500,transition:"all 0.12s"}}>
            <span>{m.icon}</span>{m.label}
          </button>
        );
      })}
    </div>
  );
}
function SaveIndicator(){
  const status = useSaveStatus();
  if(status==="idle") return null;
  const MAP = {
    saving:{label:"Saving…",color:C.muted,pulse:true},
    saved:{label:"✓ Saved",color:C.green,pulse:false},
    error:{label:"⚠ Save failed",color:C.red,pulse:false},
  };
  const m = MAP[status]; if(!m) return null;
  return <span style={{fontFamily:mono,fontSize:10,color:m.color,letterSpacing:"0.04em",display:"flex",alignItems:"center",gap:5,whiteSpace:"nowrap"}}>{m.pulse&&<span style={{animation:"pulse 1s infinite",display:"inline-block"}}>◉</span>}{m.label}</span>;
}
function SLabel({children,accent}){return <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}><div style={{width:3,height:13,background:accent||C.blue,borderRadius:2}}/><span style={{fontFamily:mono,fontSize:10,color:accent||C.blue,textTransform:"uppercase",letterSpacing:"0.1em",fontWeight:600}}>{children}</span></div>;}
function Card({children,style,onClick}){const [h,setH]=useState(false);return <div onClick={onClick} onMouseEnter={()=>onClick&&setH(true)} onMouseLeave={()=>setH(false)} style={{background:h?C.surface+"dd":C.panel,border:`1px solid ${h?C.borderHi:C.border}`,borderRadius:8,transition:"all 0.15s",cursor:onClick?"pointer":"default",...style}}>{children}</div>;}
function Btn({children,onClick,accent,disabled,small,outlined,full}){
  const col=accent||C.blue;const [h,setH]=useState(false);
  return <button onClick={onClick} disabled={disabled} onMouseEnter={()=>setH(true)} onMouseLeave={()=>setH(false)} style={{background:disabled?C.faint:outlined?"transparent":h?col+"30":col+"1a",border:`1px solid ${disabled?C.border:col+"55"}`,borderRadius:6,color:disabled?C.muted:col,padding:small?"8px 12px":"10px 18px",fontFamily:mono,fontSize:small?11:12,fontWeight:500,transition:"all 0.15s",width:full?"100%":"auto",display:full?"block":"inline-block",textAlign:"center"}}>{children}</button>;
}
function Input({value,onChange,placeholder,style}){return <input value={value} onChange={onChange} placeholder={placeholder} onKeyDown={e=>handleScriptKeyDown(e,value,onChange)} style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:6,padding:"10px 13px",color:C.text,fontFamily:mono,fontSize:13,width:"100%",...style}}/>;}
function Textarea({value,onChange,placeholder,rows=6}){return <textarea value={value} onChange={onChange} placeholder={placeholder} rows={rows} onKeyDown={e=>handleScriptKeyDown(e,value,onChange)} style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:6,padding:"12px 13px",color:C.text,fontFamily:mono,fontSize:12,lineHeight:1.8,resize:"vertical",width:"100%"}}/>;}

// ── EditableText: click any text to edit it inline ────────────────────────────
function EditableText({value,onSave,placeholder,style,multiline,tag:Tag="div",renderDisplay,readOnly}){
  const [editing,setEditing]=useState(false);
  const [draft,setDraft]=useState(value||"");
  const [h,setH]=useState(false);
  const ref=useRef();
  useEffect(()=>{ if(!editing) setDraft(value||""); },[value,editing]);
  useEffect(()=>{ if(editing&&ref.current){ ref.current.focus(); if(!multiline) ref.current.select(); } },[editing]);
  const commit=()=>{ setEditing(false); if(draft!==(value||"")) onSave(draft); };
  const cancel=()=>{ setDraft(value||""); setEditing(false); };
  if(readOnly){
    const empty2 = !value || value.length===0;
    return <Tag style={{cursor:"default",...style}}>{renderDisplay ? renderDisplay(value) : (empty2 ? <span style={{color:C.faint,fontStyle:"italic"}}>{placeholder||"—"}</span> : value)}</Tag>;
  }
  if(editing){
    const InputComp = multiline?"textarea":"input";
    return <InputComp ref={ref} value={draft} onChange={e=>setDraft(e.target.value)}
      onClick={e=>e.stopPropagation()}
      onBlur={commit}
      onKeyDown={e=>{ if(handleScriptKeyDown(e,draft,ev=>setDraft(ev.target.value)))return; if(e.key==="Enter"&&!multiline){e.preventDefault();commit();} if(e.key==="Escape"){e.preventDefault();cancel();} }}
      rows={multiline?4:undefined}
      placeholder={placeholder}
      style={{background:C.surface,border:`1px solid ${C.blue}66`,borderRadius:4,color:C.text,fontFamily:"inherit",fontSize:"inherit",fontWeight:"inherit",lineHeight:"inherit",padding:"3px 6px",width:"100%",resize:multiline?"vertical":"none",display:"block",...style}}/>;
  }
  const empty = !value || value.length===0;
  return (
    <Tag onClick={e=>{e.stopPropagation();setEditing(true);}} onMouseEnter={()=>setH(true)} onMouseLeave={()=>setH(false)} title="Click to edit"
      style={{cursor:"text",borderBottom:`1px dashed ${h?C.muted:"transparent"}`,transition:"border-color 0.12s",...style}}>
      {renderDisplay ? renderDisplay(value) : (empty ? <span style={{color:C.faint,fontStyle:"italic"}}>{placeholder||"Click to add…"}</span> : value)}
    </Tag>
  );
}

// ── Name gate: shown once per browser before the app is usable ───────────────
function NameGate({ onSubmit }) {
  const [val, setVal] = useState("");
  const taken = normName(val)===ADMIN_DISPLAY;
  const submit = () => { if (val.trim() && !taken) onSubmit(val.trim()); };
  return (
    <div style={{ height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: C.bg, padding: 20 }}>
      <GlobalStyles/>
      <div className="fade-up" style={{ width: "100%", maxWidth: 340, display: "flex", flexDirection: "column", gap: 18, textAlign: "center" }}>
        <div>
          <div style={{ fontFamily: serif, fontSize: 28, fontWeight: 700, color: C.text }}>Pria<span style={{ color: C.orange }}>bora</span></div>
          <div style={{ fontFamily: mono, fontSize: 10, color: C.muted, marginTop: 4, letterSpacing: "0.07em" }}>CHEMISTRY SUITE</div>
        </div>
        <p style={{ fontFamily: mono, fontSize: 12, color: C.muted, lineHeight: 1.7 }}>What's your name? This tags anything you add so everyone can see who contributed what.</p>
        <input autoFocus value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === "Enter") submit(); }} placeholder="Your name…"
          style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, padding: "12px 14px", color: C.text, fontFamily: mono, fontSize: 14, textAlign: "center" }}/>
        {taken&&<div style={{ fontFamily: mono, fontSize: 11, color: C.red }}>That name is already taken. Please pick another.</div>}
        <Btn onClick={submit} accent={C.orange} disabled={!val.trim()||taken}>Continue</Btn>
      </div>
    </div>
  );
}

// ── Mobile Sheet (slides up from bottom) ──────────────────────────────────────
function Sheet({open, onClose, children, title}) {
  if (!open) return null;
  return (
    <div style={{position:"fixed",inset:0,zIndex:200,display:"flex",flexDirection:"column",justifyContent:"flex-end"}}>
      <div onClick={onClose} className="fade-in" style={{position:"absolute",inset:0,background:"#000000aa"}}/>
      <div className="slide-up" style={{position:"relative",background:C.panel,borderRadius:"16px 16px 0 0",border:`1px solid ${C.borderHi}`,borderBottom:"none",maxHeight:"88vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"16px 20px",borderBottom:`1px solid ${C.border}`,flexShrink:0}}>
          <span style={{fontFamily:serif,fontSize:16,color:C.text,fontWeight:700}}>{title}</span>
          <button onClick={onClose} style={{background:"none",border:"none",color:C.muted,fontSize:22,lineHeight:1,padding:"0 4px"}}>✕</button>
        </div>
        <div style={{overflowY:"auto",flex:1,padding:"16px 20px 32px"}}>{children}</div>
      </div>
    </div>
  );
}

// ── Mobile bottom tab bar ─────────────────────────────────────────────────────
const NAV = [
  {id:"table",   label:"Table",    icon:"⊡"},
  {id:"db",      label:"DB",       icon:"◈"},
  {id:"spectrum",label:"Spectra",  icon:"⌇"},
  {id:"reports", label:"Reports",  icon:"⊞"},
  {id:"notebook",label:"Notes",    icon:"◻"},
  {id:"ymula",   label:"Ymula",    icon:"⋔"},
  {id:"resources",label:"Finding shite",icon:"⌕"},
];
// Full display title for a NAV label (short label -> expanded module name)
const moduleTitle = l => l==="DB"?"Reference DB":l==="Spectra"?"Spectrum Analyser":l==="Table"?"Periodic Table":l==="Ymula"?"Ymula Tree":l;

function BottomTabBar({tab, setTab, counts}) {
  return (
    <div className="safe-bottom" style={{position:"fixed",bottom:0,left:0,right:0,background:C.surface,borderTop:`1px solid ${C.border}`,display:"flex",zIndex:100}}>
      {NAV.map(n=>{
        const active=tab===n.id;
        return (
          <button key={n.id} onClick={()=>setTab(n.id)} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",gap:3,padding:"10px 4px 8px",background:"none",border:"none",color:active?C.orange:C.muted,transition:"color 0.12s"}}>
            <span style={{fontSize:18,lineHeight:1}}>{n.icon}</span>
            <span style={{fontFamily:mono,fontSize:9,fontWeight:active?600:400,letterSpacing:"0.04em"}}>{n.label}</span>
            {counts[n.id]>0&&<span style={{position:"absolute",top:6,width:14,height:14,borderRadius:"50%",background:C.orange,color:C.bg,fontFamily:mono,fontSize:8,display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700}}>{counts[n.id]>9?"9+":counts[n.id]}</span>}
          </button>
        );
      })}
    </div>
  );
}

// ── Desktop sidebar ───────────────────────────────────────────────────────────
function Sidebar({tab, setTab, counts, open, onClose, isMobile, username, isAdmin, onSwitchUser, dbEntries, reports, notes, onNavigate}) {
  const searchProps={dbEntries,reports,notes};
  if (isMobile) {
    return (
      <>
        {open && <div onClick={onClose} className="fade-in" style={{position:"fixed",inset:0,background:"#000000aa",zIndex:150}}/>}
        <div className={open?"slide-in":""} style={{position:"fixed",top:0,left:0,bottom:0,width:260,background:C.surface,borderRight:`1px solid ${C.border}`,display:"flex",flexDirection:"column",padding:"20px 0",zIndex:160,transform:open?"translateX(0)":"translateX(-100%)",transition:"transform 0.25s ease"}}>
          <SidebarContent tab={tab} setTab={id=>{setTab(id);onClose();}} counts={counts} username={username} isAdmin={isAdmin} onSwitchUser={onSwitchUser} {...searchProps} onNavigate={(t,e)=>{onNavigate(t,e);onClose();}}/>
        </div>
      </>
    );
  }
  return (
    <div style={{width:218,flexShrink:0,borderRight:`1px solid ${C.border}`,background:C.surface,display:"flex",flexDirection:"column",padding:"20px 0"}}>
      <SidebarContent tab={tab} setTab={setTab} counts={counts} username={username} isAdmin={isAdmin} onSwitchUser={onSwitchUser} {...searchProps} onNavigate={onNavigate}/>
    </div>
  );
}

// ── Global search (sidebar) ───────────────────────────────────────────────────
// Searches every module at once: elements (name, symbol, number, aka names), DB
// entries (names, aka, formula, all text), lab reports and notes. Title matches
// rank first; text matches show a short snippet. Enter opens the top result.
const SEARCH_GROUPS=[
  {type:"table",label:"Periodic Table",color:C.orange},
  {type:"db",label:"Reference DB",color:C.green},
  {type:"reports",label:"Lab Reports",color:C.teal},
  {type:"notebook",label:"Notebook",color:C.purple},
];
function searchSnippet(text,q){
  const i=text.toLowerCase().indexOf(q);if(i<0)return "";
  const start=Math.max(0,i-25),end=Math.min(text.length,i+q.length+35);
  return (start>0?"…":"")+text.slice(start,end).replace(/\s+/g," ")+(end<text.length?"…":"");
}
// Score: 3 = name starts with q, 2 = name contains q, 1 = aka/formula, 0.5 = body text.
function scoreMatch(q,names,others,body){
  const n=names.map(s=>(s||"").toLowerCase());
  if(n.some(s=>s.startsWith(q)))return {score:3};
  if(n.some(s=>s.includes(q)))return {score:2};
  const o=others.find(s=>s&&s.toLowerCase().includes(q));if(o)return {score:1,hint:`aka ${o}`};
  const b=body.filter(Boolean).join(" \n ");
  if(b.toLowerCase().includes(q))return {score:0.5,hint:searchSnippet(b,q)};
  return null;
}
function GlobalSearch({dbEntries,reports,notes,onNavigate}){
  const {aliases:elemAliases}=useContext(ElementsContext);
  const [q,setQ]=useState("");
  const [open,setOpen]=useState(false);
  const query=q.trim().toLowerCase();
  const results=[];
  if(query){
    for(const el of ELEMENTS){
      const m=String(el.n)===query||el.sym.toLowerCase()===query?{score:3}:scoreMatch(query,[el.name],elementAliases(el,elemAliases),[]);
      if(m)results.push({type:"table",id:el.n,title:`${el.sym} · ${el.name}`,...m});
    }
    for(const e of dbEntries||[]){
      const m=scoreMatch(query,[e.name],[...(e.aliases||[]),e.properties?.formula],[e.summary,e.history,e.generalInfo,...Object.values(e.sections||{}),(e.tags||[]).join(" ")]);
      if(m)results.push({type:"db",id:e.id,title:e.name,...m});
    }
    for(const r of reports||[]){const m=scoreMatch(query,[r.title],[],reportTexts(r).slice(1));if(m)results.push({type:"reports",id:r.id,title:r.title,...m});}
    for(const n of notes||[]){const m=scoreMatch(query,[n.title],[],noteTexts(n).slice(1));if(m)results.push({type:"notebook",id:n.id,title:n.title,...m});}
    results.sort((a,b)=>b.score-a.score);
  }
  const PER_GROUP=4;
  const groups=SEARCH_GROUPS.map(g=>({...g,all:results.filter(r=>r.type===g.type)})).filter(g=>g.all.length);
  const go=r=>{onNavigate(r.type,{id:r.id});setQ("");setOpen(false);};
  return (
    <div style={{position:"relative"}}>
      <input value={q} onChange={e=>{setQ(e.target.value);setOpen(true);}} onFocus={()=>setOpen(true)} onBlur={()=>setOpen(false)}
        onKeyDown={e=>{if(e.key==="Enter"&&results[0]){e.preventDefault();go(results[0]);}if(e.key==="Escape"){setQ("");e.currentTarget.blur();}}}
        placeholder="⌕ Search everything…" style={{background:C.panel,border:`1px solid ${C.border}`,borderRadius:6,padding:"9px 11px",color:C.text,fontFamily:mono,fontSize:12,width:"100%"}}/>
      {open&&query&&<div className="fade-in" style={{position:"absolute",top:"calc(100% + 6px)",left:0,width:"max(100%, 300px)",maxWidth:"calc(100vw - 32px)",maxHeight:"65vh",overflowY:"auto",background:C.panel,border:`1px solid ${C.borderHi}`,borderRadius:8,boxShadow:"0 12px 32px #00000088",zIndex:200,padding:8}}>
        {!groups.length?<div style={{fontFamily:mono,fontSize:11,color:C.faint,padding:"10px 6px"}}>Nothing found for “{q.trim()}”.</div>:
        groups.map(g=>(
          <div key={g.type} style={{marginBottom:6}}>
            <div style={{fontFamily:mono,fontSize:9,color:g.color,textTransform:"uppercase",letterSpacing:"0.08em",padding:"6px 6px 4px",display:"flex",justifyContent:"space-between"}}><span>{g.label}</span><span style={{color:C.faint}}>{g.all.length}</span></div>
            {g.all.slice(0,PER_GROUP).map(r=>(
              <div key={r.id} onMouseDown={e=>{e.preventDefault();go(r);}} className="hover-row" style={{padding:"7px 8px",borderRadius:5,cursor:"pointer",borderLeft:`2px solid ${g.color}55`}}>
                <div style={{fontFamily:serif,fontSize:13,color:C.text,fontWeight:600}}>{r.title}</div>
                {r.hint&&<div style={{fontFamily:mono,fontSize:10,color:C.muted,marginTop:2,lineHeight:1.5}}>{r.hint}</div>}
              </div>
            ))}
            {g.all.length>PER_GROUP&&<div style={{fontFamily:mono,fontSize:9,color:C.faint,padding:"2px 8px"}}>+{g.all.length-PER_GROUP} more — keep typing to narrow down</div>}
          </div>
        ))}
      </div>}
    </div>
  );
}

function SidebarContent({tab, setTab, counts, username, isAdmin, onSwitchUser, dbEntries, reports, notes, onNavigate}) {
  return (
    <>
      <div style={{padding:"0 20px 14px"}}>
        <div style={{fontFamily:serif,fontSize:21,fontWeight:700,color:C.text}}>Pria<span style={{color:C.orange}}>bora</span></div>
        <div style={{fontFamily:mono,fontSize:9,color:C.muted,marginTop:2,letterSpacing:"0.07em"}}>PRIABORA · CHEMISTRY SUITE</div>
      </div>
      <div style={{padding:"0 12px 18px"}}>
        <GlobalSearch dbEntries={dbEntries} reports={reports} notes={notes} onNavigate={onNavigate}/>
      </div>
      <div style={{flex:1,padding:"0 10px",display:"flex",flexDirection:"column",gap:3}}>
        {NAV.map(n=>{const active=tab===n.id;return(
          <button key={n.id} onClick={()=>setTab(n.id)} style={{display:"flex",alignItems:"center",gap:10,background:active?C.orange+"18":"transparent",border:`1px solid ${active?C.orange+"40":"transparent"}`,borderRadius:7,padding:"11px 12px",color:active?C.orange:C.muted,fontFamily:mono,fontSize:15,fontWeight:active?600:400,transition:"all 0.12s",textAlign:"left",width:"100%"}}>
            <span style={{fontSize:15,opacity:0.8}}>{n.icon}</span>
            <span style={{flex:1}}>{n.label==="DB"?"Reference DB":n.label==="Spectra"?"Spectrum Analyser":n.label==="Table"?"Periodic Table":n.label}</span>
            {counts[n.id]>0&&<span style={{fontFamily:mono,fontSize:14,color:active?C.orange+"aa":C.faint,background:active?C.orange+"15":C.panel,border:`1px solid ${active?C.teal+"30":C.border}`,borderRadius:10,padding:"1px 6px"}}>{counts[n.id]}</span>}
          </button>
        );})}
      </div>
      <div style={{padding:"16px 20px",borderTop:`1px solid ${C.border}`,display:"flex",flexDirection:"column",gap:8}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}>
          <div style={{fontFamily:mono,fontSize:10,color:C.muted,display:"flex",alignItems:"center",gap:6,minWidth:0}}>
            <span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{username}</span>
            {isAdmin&&<Pill label="Admin" color={C.orange} small/>}
          </div>
          <button onClick={onSwitchUser} style={{background:"none",border:"none",color:C.faint,fontFamily:mono,fontSize:9,textDecoration:"underline",padding:0,flexShrink:0}}>switch</button>
        </div>
        {/* Backup = export everything to a file. Restore (import, overwrites everyone's
            data) is admin-only so nobody can wipe the shared data by accident. */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,fontFamily:mono,fontSize:9,color:C.faint,lineHeight:1.6}}>
          <span>Synced to cloud.</span>
          <span style={{display:"flex",gap:8}}>
            <button onClick={exportAllData} title="Download a backup file of all data" style={{background:"none",border:"none",color:C.faint,fontFamily:mono,fontSize:9,textDecoration:"underline",padding:0}}>backup</button>
            {isAdmin&&<label title="Restore from a backup file — overwrites current data" style={{color:C.faint,textDecoration:"underline",cursor:"pointer"}}>
              <input type="file" accept="application/json" style={{display:"none"}} onChange={e=>{if(e.target.files[0])importAllData(e.target.files[0]);e.target.value="";}}/>restore
            </label>}
          </span>
        </div>
      </div>
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// LINK PICKER MODAL
// ═══════════════════════════════════════════════════════════════════════════════
function LinkPickerModal({dbEntries,spectraResults,currentLinkedSpectra,currentLinkedDbIds,onConfirm,onClose,title="Link related entries"}) {
  const [selS,setSelS]=useState(currentLinkedSpectra||[]);
  const [selD,setSelD]=useState(currentLinkedDbIds||[]);
  const tS=id=>setSelS(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);
  const tD=id=>setSelD(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);
  const isMobile=useIsMobile();
  const [categories]=useLS("priabora-categories",DEFAULT_CATEGORIES);
  const inner=(
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      {spectraResults?.length>0&&<div><SLabel accent={C.blue}>Reports</SLabel>{spectraResults.map(r=><label key={r.id} style={{display:"flex",alignItems:"center",gap:10,padding:"11px 12px",borderRadius:6,background:selS.includes(r.id)?C.blue+"12":C.surface,border:`1px solid ${selS.includes(r.id)?C.blue+"40":C.border}`,marginBottom:6,cursor:"pointer"}}><input type="checkbox" checked={selS.includes(r.id)} onChange={()=>tS(r.id)} style={{accentColor:C.blue,width:16,height:16}}/><span style={{fontFamily:serif,fontSize:13,color:C.text,fontWeight:600}}>{r.title||r.name}</span></label>)}</div>}
      {dbEntries?.length>0&&<div><SLabel accent={C.green}>Reference Database</SLabel>{dbEntries.map(e=>{const firstCat=getEntryCats(e)[0];return<label key={e.id} style={{display:"flex",alignItems:"center",gap:10,padding:"11px 12px",borderRadius:6,background:selD.includes(e.id)?C.green+"12":C.surface,border:`1px solid ${selD.includes(e.id)?C.green+"40":C.border}`,marginBottom:6,cursor:"pointer"}}><input type="checkbox" checked={selD.includes(e.id)} onChange={()=>tD(e.id)} style={{accentColor:C.green,width:16,height:16}}/><div><div style={{fontFamily:serif,fontSize:13,color:C.text,fontWeight:600}}>{e.name}</div>{firstCat&&<Pill label={categories.find(c=>c.id===firstCat)?.label||firstCat} color={catColor(firstCat,categories)} small/>}</div></label>;})}</div>}
      {!spectraResults?.length&&!dbEntries?.length&&<p style={{fontFamily:mono,fontSize:12,color:C.muted,textAlign:"center",padding:"20px 0"}}>No entries to link yet.</p>}
      <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
        <Btn onClick={onClose} accent={C.muted} small outlined>Cancel</Btn>
        <Btn onClick={()=>onConfirm(selS,selD)} accent={C.teal} small>Confirm ({selS.length+selD.length})</Btn>
      </div>
    </div>
  );
  if (isMobile) return <Sheet open onClose={onClose} title={title}>{inner}</Sheet>;
  return (
    <div style={{position:"fixed",inset:0,background:"#000000bb",zIndex:300,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div style={{background:C.panel,border:`1px solid ${C.borderHi}`,borderRadius:12,width:"100%",maxWidth:500,maxHeight:"78vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>
        <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}><span style={{fontFamily:serif,fontSize:15,color:C.text,fontWeight:700}}>{title}</span><button onClick={onClose} style={{background:"none",border:"none",color:C.muted,fontSize:18}}>✕</button></div>
        <div style={{overflowY:"auto",padding:"14px 20px",flex:1}}>{inner}</div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// LINK SUGGEST MODAL — shown at save time when text mentions are detected.
// Nothing is linked automatically; every match starts unticked and the person
// opts in per-item, then confirms (or skips) before the entry actually saves.
// ═══════════════════════════════════════════════════════════════════════════════
function LinkSuggestModal({elements=[],dbEntries=[],reports=[],notes=[],allDbEntries=[],allReports=[],allNotes=[],excludeElements=[],onConfirm,onSkip,mode="save",title}) {
  const [selEl,setSelEl]=useState([]);
  const [selDb,setSelDb]=useState([]);
  const [selRep,setSelRep]=useState([]);
  const [selNote,setSelNote]=useState([]);
  const [manualEl,setManualEl]=useState([]);
  const [manualDb,setManualDb]=useState([]);
  const [manualRep,setManualRep]=useState([]);
  const [manualNote,setManualNote]=useState([]);
  const [search,setSearch]=useState("");
  const isMobile=useIsMobile();
  const toggle=setter=>id=>setter(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);
  const total=selEl.length+selDb.length+selRep.length+selNote.length;

  const shownElIds=new Set([...elements.map(e=>e.n),...manualEl.map(e=>e.n),...excludeElements]);
  const shownDbIds=new Set([...dbEntries.map(e=>e.id),...manualDb.map(e=>e.id)]);
  const shownRepIds=new Set([...reports.map(e=>e.id),...manualRep.map(e=>e.id)]);
  const shownNoteIds=new Set([...notes.map(e=>e.id),...manualNote.map(e=>e.id)]);

  const {aliases:elemAliases}=useContext(ElementsContext);
  const q=search.trim().toLowerCase();
  const searchResults = q.length>0 ? {
    el: ELEMENTS.filter(e=>!shownElIds.has(e.n)&&([e.name,...elementAliases(e,elemAliases)].some(n=>n.toLowerCase().includes(q))||e.sym.toLowerCase().includes(q))).slice(0,6),
    db: allDbEntries.filter(e=>!shownDbIds.has(e.id)&&entryNames(e).some(n=>n.toLowerCase().includes(q))).slice(0,6),
    rep: allReports.filter(e=>!shownRepIds.has(e.id)&&e.title.toLowerCase().includes(q)).slice(0,6),
    note: allNotes.filter(e=>!shownNoteIds.has(e.id)&&e.title.toLowerCase().includes(q)).slice(0,6),
  } : null;
  const hasResults = searchResults && (searchResults.el.length+searchResults.db.length+searchResults.rep.length+searchResults.note.length>0);

  const addManualEl=el=>{setManualEl(p=>[...p,el]);setSelEl(p=>[...p,el.n]);setSearch("");};
  const addManualDb=e=>{setManualDb(p=>[...p,e]);setSelDb(p=>[...p,e.id]);setSearch("");};
  const addManualRep=r=>{setManualRep(p=>[...p,r]);setSelRep(p=>[...p,r.id]);setSearch("");};
  const addManualNote=n=>{setManualNote(p=>[...p,n]);setSelNote(p=>[...p,n.id]);setSearch("");};

  const displayEl=[...elements,...manualEl];
  const displayDb=[...dbEntries,...manualDb];
  const displayRep=[...reports,...manualRep];
  const displayNote=[...notes,...manualNote];

  const Row=({checked,onChange,color,children})=>(
    <label style={{display:"flex",alignItems:"center",gap:10,padding:"10px 12px",borderRadius:6,background:checked?color+"12":C.surface,border:`1px solid ${checked?color+"40":C.border}`,marginBottom:6,cursor:"pointer"}}>
      <input type="checkbox" checked={checked} onChange={onChange} style={{accentColor:color,width:16,height:16,flexShrink:0}}/>
      {children}
    </label>
  );
  const SearchHit=({onClick,children})=>(
    <button onClick={onClick} style={{display:"flex",alignItems:"center",gap:8,background:C.surface,border:`1px solid ${C.border}`,borderRadius:5,padding:"8px 10px",fontFamily:mono,fontSize:11,color:C.text,textAlign:"left",width:"100%"}}>
      {children}<span style={{marginLeft:"auto",color:C.orange,fontSize:9,flexShrink:0}}>+ add</span>
    </button>
  );

  const inner=(
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <p style={{fontFamily:mono,fontSize:11,color:C.muted,lineHeight:1.7}}>{mode==="save"?"Found mentions of these existing entries in the text. Tick any you'd like to link — nothing is linked automatically.":"Search for anything to link to this entry."}</p>
      {displayEl.length>0&&<div><SLabel accent={C.blue}>Elements</SLabel>{displayEl.map(el=>{const col=ELEM_CAT[el.cat]||C.blue;return(
        <Row key={"el"+el.n} checked={selEl.includes(el.n)} onChange={()=>toggle(setSelEl)(el.n)} color={col}>
          <span style={{fontFamily:serif,fontSize:13,color:col,fontWeight:700,width:26}}>{el.sym}</span>
          <span style={{fontFamily:mono,fontSize:12,color:C.text}}>{el.name}</span>
        </Row>
      );})}</div>}
      {displayDb.length>0&&<div><SLabel accent={C.green}>Reference Database</SLabel>{displayDb.map(e=>(
        <Row key={"db"+e.id} checked={selDb.includes(e.id)} onChange={()=>toggle(setSelDb)(e.id)} color={C.green}>
          <span style={{fontFamily:serif,fontSize:13,color:C.text,fontWeight:600}}>{e.name}</span>
        </Row>
      ))}</div>}
      {displayRep.length>0&&<div><SLabel accent={C.teal}>Lab Reports</SLabel>{displayRep.map(r=>(
        <Row key={"rep"+r.id} checked={selRep.includes(r.id)} onChange={()=>toggle(setSelRep)(r.id)} color={C.teal}>
          <span style={{fontFamily:serif,fontSize:13,color:C.text,fontWeight:600}}>{r.title}</span>
        </Row>
      ))}</div>}
      {displayNote.length>0&&<div><SLabel accent={C.purple}>Notebook</SLabel>{displayNote.map(n=>(
        <Row key={"note"+n.id} checked={selNote.includes(n.id)} onChange={()=>toggle(setSelNote)(n.id)} color={C.purple}>
          <span style={{fontFamily:serif,fontSize:13,color:C.text,fontWeight:600}}>{n.title}</span>
        </Row>
      ))}</div>}
      <div>
        <SLabel accent={C.orange}>Add manually</SLabel>
        <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search elements, DB, reports, notes…"/>
        {q.length>0&&(hasResults?(
          <div style={{marginTop:8,display:"flex",flexDirection:"column",gap:5,maxHeight:200,overflowY:"auto"}}>
            {searchResults.el.map(el=>{const col=ELEM_CAT[el.cat]||C.blue;return(
              <SearchHit key={"sel"+el.n} onClick={()=>addManualEl(el)}><span style={{color:col,fontWeight:700,fontFamily:serif}}>{el.sym}</span>{el.name}</SearchHit>
            );})}
            {searchResults.db.map(e=><SearchHit key={"sdb"+e.id} onClick={()=>addManualDb(e)}>◈ {e.name}</SearchHit>)}
            {searchResults.rep.map(r=><SearchHit key={"srep"+r.id} onClick={()=>addManualRep(r)}>⊞ {r.title}</SearchHit>)}
            {searchResults.note.map(n=><SearchHit key={"snote"+n.id} onClick={()=>addManualNote(n)}>◻ {n.title}</SearchHit>)}
          </div>
        ):<p style={{fontFamily:mono,fontSize:10,color:C.faint,marginTop:6}}>No matches.</p>)}
      </div>
      <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
        <Btn onClick={onSkip} accent={C.muted} small outlined>{mode==="save"?"Skip & save":"Close"}</Btn>
        <Btn onClick={()=>onConfirm({elements:selEl,db:selDb,reports:selRep,notes:selNote})} accent={C.teal} small disabled={mode==="manage"&&total===0}>{mode==="save"?(total>0?`Link ${total} & save`:"Save"):(total>0?`Add ${total} link${total>1?"s":""}`:"Add links")}</Btn>
      </div>
    </div>
  );
  const modalTitle = title || (mode==="save"?"Link detected entries":"Add links");
  if (isMobile) return <Sheet open onClose={onSkip} title={modalTitle}>{inner}</Sheet>;
  return (
    <div style={{position:"fixed",inset:0,background:"#000000bb",zIndex:300,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div style={{background:C.panel,border:`1px solid ${C.borderHi}`,borderRadius:12,width:"100%",maxWidth:480,maxHeight:"80vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>
        <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <span style={{fontFamily:serif,fontSize:15,color:C.text,fontWeight:700}}>{modalTitle}</span>
          <button onClick={onSkip} style={{background:"none",border:"none",color:C.muted,fontSize:18}}>✕</button>
        </div>
        <div style={{overflowY:"auto",padding:"16px 20px",flex:1}}>{inner}</div>
      </div>
    </div>
  );
}

// Renders the explicit, user-confirmed links stored on an entry (as opposed to
// ElementMentionPills, which is a live, read-only scan of the text — never stored).
function LinkedEntriesDisplay({entry,dbEntries,reports,notes,onNavigate}) {
  const els=(entry.linkedElements||[]).map(n=>ELEMENTS.find(e=>e.n===n)).filter(Boolean);
  const dbs=(entry.linkedDbIds||[]).map(id=>(dbEntries||[]).find(e=>e.id===id)).filter(Boolean);
  const reps=(entry.linkedReportIds||[]).map(id=>(reports||[]).find(r=>r.id===id)).filter(Boolean);
  const nts=(entry.linkedNoteIds||[]).map(id=>(notes||[]).find(n=>n.id===id)).filter(Boolean);
  if(!els.length&&!dbs.length&&!reps.length&&!nts.length) return null;
  return (
    <div>
      <SLabel accent={C.orange}>Linked Entries</SLabel>
      <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
        {els.map(el=>{const col=ELEM_CAT[el.cat]||C.blue;return(
          <button key={"lel"+el.n} onClick={()=>onNavigate("table",{id:el.n})}
            style={{display:"flex",alignItems:"center",gap:6,background:col+"14",border:`1px solid ${col}40`,borderRadius:5,padding:"6px 10px",fontFamily:mono,fontSize:11,transition:"all 0.12s"}}
            onMouseEnter={e=>e.currentTarget.style.background=col+"25"} onMouseLeave={e=>e.currentTarget.style.background=col+"14"}>
            <span style={{color:col,fontWeight:700,fontFamily:serif,fontSize:12}}>{el.sym}</span><span style={{color:C.muted}}>{el.name}</span>
          </button>
        );})}
        {dbs.map(e=>(
          <button key={"ldb"+e.id} onClick={()=>onNavigate("db",{id:e.id})}
            style={{background:C.green+"14",border:`1px solid ${C.green}40`,borderRadius:5,padding:"6px 10px",fontFamily:mono,fontSize:11,color:C.muted,transition:"all 0.12s"}}
            onMouseEnter={e2=>e2.currentTarget.style.background=C.green+"25"} onMouseLeave={e2=>e2.currentTarget.style.background=C.green+"14"}>◈ {e.name}</button>
        ))}
        {reps.map(r=>(
          <button key={"lrep"+r.id} onClick={()=>onNavigate("reports",{id:r.id})}
            style={{background:C.teal+"14",border:`1px solid ${C.teal}40`,borderRadius:5,padding:"6px 10px",fontFamily:mono,fontSize:11,color:C.muted,transition:"all 0.12s"}}
            onMouseEnter={e2=>e2.currentTarget.style.background=C.teal+"25"} onMouseLeave={e2=>e2.currentTarget.style.background=C.teal+"14"}>⊞ {r.title}</button>
        ))}
        {nts.map(n=>(
          <button key={"lnote"+n.id} onClick={()=>onNavigate("notebook",{id:n.id})}
            style={{background:C.purple+"14",border:`1px solid ${C.purple}40`,borderRadius:5,padding:"6px 10px",fontFamily:mono,fontSize:11,color:C.muted,transition:"all 0.12s"}}
            onMouseEnter={e2=>e2.currentTarget.style.background=C.purple+"25"} onMouseLeave={e2=>e2.currentTarget.style.background=C.purple+"14"}>◻ {n.title}</button>
        ))}
      </div>
    </div>
  );
}

// ── Links browser (Links tab on elements and DB entries) ─────────────────────
// Two groups with shared search / type filter / sort: "Linked" (confirmed, stored
// links in either direction) and "Suggested" (live text mentions not yet linked or
// ignored). Nothing becomes a link until someone clicks Link.
// item: {type:"db"|"reports"|"notebook"|"table", id, ref, title, date?, sub?, color?}
const LINK_TYPE_META={
  db:{label:"Reference DB",short:"DB",color:C.green,nav:"db"},
  reports:{label:"Lab Reports",short:"Reports",color:C.teal,nav:"reports"},
  notebook:{label:"Notebook",short:"Notes",color:C.purple,nav:"notebook"},
  table:{label:"Element",short:"Elements",color:C.orange,nav:"table"},
};
const LINK_SORTS=[{id:"recent",label:"Most recent"},{id:"alpha",label:"A–Z"},{id:"type",label:"By type"}];
const linkKey=item=>`${item.type}:${item.id}`;
const linkItem={
  db:e=>({type:"db",id:e.id,ref:e,title:e.name,date:e.date,sub:getEntryCats(e)[0]}),
  reports:r=>({type:"reports",id:r.id,ref:r,title:r.title,date:r.date}),
  notebook:n=>({type:"notebook",id:n.id,ref:n,title:n.title,date:n.date}),
  table:el=>({type:"table",id:el.n,ref:{id:el.n},title:el.name,sub:el.sym,color:ELEM_CAT[el.cat]}),
};
function LinksBrowser({linked,suggested,onNavigate,onLink,onIgnore,canEdit,accent,name}){
  const [filter,setFilter]=useState("all");
  const [sort,setSort]=useState("recent");
  const [search,setSearch]=useState("");
  const all=[...linked,...suggested];
  if(!all.length) return <div style={{textAlign:"center",padding:"28px 10px",color:C.faint,fontFamily:mono,fontSize:11,lineHeight:2}}>Nothing links to or mentions {name} yet.<br/><span style={{color:C.muted}}>Links and mentions will show up here.</span></div>;
  const q=search.trim().toLowerCase();
  const prep=list=>list.filter(l=>(filter==="all"||l.type===filter)&&(!q||(l.title||"").toLowerCase().includes(q))).sort((a,b)=>{
    if(sort==="alpha") return (a.title||"").localeCompare(b.title||"");
    if(sort==="type") return LINK_TYPE_META[a.type].label.localeCompare(LINK_TYPE_META[b.type].label) || (a.title||"").localeCompare(b.title||"");
    return (b.date||"").localeCompare(a.date||""); // recent first (default)
  });
  const shownLinked=prep(linked),shownSuggested=prep(suggested);
  const filters=[{id:"all",label:"All"},...["db","reports","notebook","table"].filter(t=>t!=="table"||all.some(l=>l.type==="table")).map(t=>({id:t,label:LINK_TYPE_META[t].short}))];
  const smallBtn=(c,filled)=>({background:filled?c+"1a":"none",border:`1px solid ${filled?c+"55":C.border}`,borderRadius:5,color:filled?c:C.muted,padding:"3px 9px",fontFamily:mono,fontSize:10,fontWeight:500});
  const row=(item,suggest)=>{const meta=LINK_TYPE_META[item.type];const c=item.color||meta.color;return(
    <div key={linkKey(item)} onClick={()=>onNavigate(meta.nav,item.ref)} style={{background:C.surface,border:`1px solid ${c}22`,borderLeft:`3px solid ${suggest?c+"55":c}`,borderRadius:6,padding:"10px 12px",cursor:"pointer"}} onMouseEnter={e2=>e2.currentTarget.style.background=c+"0c"} onMouseLeave={e2=>e2.currentTarget.style.background=C.surface}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8}}>
        <div style={{fontFamily:serif,fontSize:12,color:suggest?C.muted:C.text,fontWeight:600,marginBottom:2}}>{item.title}</div>
        <Pill label={meta.label} color={c} small/>
      </div>
      <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
        {item.date&&<span style={{fontFamily:mono,fontSize:9,color:C.muted}}>{item.date}</span>}
        {item.sub&&<Pill label={item.sub} color={c} small/>}
        {suggest&&canEdit&&<span style={{marginLeft:"auto",display:"flex",gap:6}}>
          <button onClick={e=>{e.stopPropagation();onLink(item);}} style={smallBtn(C.teal,true)}>Link</button>
          <button onClick={e=>{e.stopPropagation();onIgnore(item);}} style={smallBtn(C.muted,false)}>Ignore</button>
        </span>}
      </div>
    </div>
  );};
  const none=<div style={{textAlign:"center",padding:"10px",color:C.faint,fontFamily:mono,fontSize:11}}>None{q||filter!=="all"?" matching":""}.</div>;
  return (
    <div style={{display:"flex",flexDirection:"column",gap:12}}>
      <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search links…"/>
      <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
        {filters.map(f=>{const cnt=f.id==="all"?all.length:all.filter(l=>l.type===f.id).length;const active=filter===f.id;const fcol=f.id==="all"?accent:LINK_TYPE_META[f.id].color;return(
          <button key={f.id} onClick={()=>setFilter(f.id)} disabled={cnt===0&&f.id!=="all"} style={{background:active?fcol+"22":C.surface,border:`1px solid ${active?fcol+"66":C.border}`,borderRadius:5,color:cnt===0&&f.id!=="all"?C.faint:active?fcol:C.muted,padding:"5px 9px",fontFamily:mono,fontSize:10,fontWeight:500,opacity:cnt===0&&f.id!=="all"?0.4:1,transition:"all 0.12s"}}>{f.label} ({cnt})</button>
        );})}
      </div>
      <div style={{display:"flex",alignItems:"center",gap:8}}>
        <span style={{fontFamily:mono,fontSize:9,color:C.faint,textTransform:"uppercase",letterSpacing:"0.06em"}}>Sort</span>
        <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
          {LINK_SORTS.map(s=>{const active=sort===s.id;return(
            <button key={s.id} onClick={()=>setSort(s.id)} style={{background:active?accent+"18":"transparent",border:`1px solid ${active?accent+"55":C.border}`,borderRadius:5,color:active?accent:C.muted,padding:"4px 8px",fontFamily:mono,fontSize:9,fontWeight:500,transition:"all 0.12s"}}>{s.label}</button>
          );})}
        </div>
      </div>
      <div>
        <SLabel accent={C.teal}>Linked ({linked.length})</SLabel>
        <div style={{display:"flex",flexDirection:"column",gap:5}}>{shownLinked.length?shownLinked.map(i=>row(i,false)):none}</div>
      </div>
      {suggested.length>0&&<div>
        <SLabel accent={C.muted}>Suggested ({suggested.length})</SLabel>
        <div style={{fontFamily:mono,fontSize:10,color:C.faint,marginTop:-4,marginBottom:8}}>Mentioned in the text but not linked yet{canEdit?" — Link to keep, Ignore to hide.":"."}</div>
        <div style={{display:"flex",flexDirection:"column",gap:5}}>{shownSuggested.length?shownSuggested.map(i=>row(i,true)):none}</div>
      </div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// ADMIN CHANGE LOG MODAL — shown once per admin session when new activity
// (adds/edits/deletes/locks) exists since their last visit.
// ═══════════════════════════════════════════════════════════════════════════════
const ACTIVITY_ACTION_COLOR = { added:C.green, edited:C.blue, deleted:C.red, locked:C.orange, unlocked:C.teal };
const ACTIVITY_MODULE_LABEL = { db:"Reference DB", reports:"Lab Reports", notebook:"Notebook", table:"Periodic Table", resources:"Finding shite", ymula:"Ymula Tree" };
function AdminChangeLogModal({activities,onClose}) {
  const isMobile=useIsMobile();
  const inner=(
    <div style={{display:"flex",flexDirection:"column",gap:10}}>
      <p style={{fontFamily:mono,fontSize:11,color:C.muted,lineHeight:1.7}}>Changes made across Priabora since your last visit.</p>
      {activities.length===0
        ? <div style={{textAlign:"center",padding:"20px 10px",color:C.faint,fontFamily:mono,fontSize:11}}>No new changes.</div>
        : activities.map(a=>{
          const col=ACTIVITY_ACTION_COLOR[a.action]||C.blue;
          return (
            <div key={a.id} style={{background:C.surface,border:`1px solid ${C.border}`,borderLeft:`3px solid ${col}`,borderRadius:6,padding:"10px 12px"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8}}>
                <span style={{fontFamily:serif,fontSize:13,color:C.text,fontWeight:600}}>{a.entry_label||"(untitled)"}</span>
                <Pill label={a.action} color={col} small/>
              </div>
              <div style={{fontFamily:mono,fontSize:10,color:C.muted,marginTop:3}}>{ACTIVITY_MODULE_LABEL[a.module]||a.module} · {a.username||"someone"} · {new Date(a.created_at).toLocaleString()}</div>
            </div>
          );
        })}
      <div style={{display:"flex",justifyContent:"flex-end"}}><Btn onClick={onClose} accent={C.orange} small>Close</Btn></div>
    </div>
  );
  if (isMobile) return <Sheet open onClose={onClose} title="Admin — Recent Changes">{inner}</Sheet>;
  return (
    <div style={{position:"fixed",inset:0,background:"#000000bb",zIndex:400,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div style={{background:C.panel,border:`1px solid ${C.borderHi}`,borderRadius:12,width:"100%",maxWidth:480,maxHeight:"78vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>
        <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <span style={{fontFamily:serif,fontSize:15,color:C.text,fontWeight:700}}>Admin — Recent Changes</span>
          <button onClick={onClose} style={{background:"none",border:"none",color:C.muted,fontSize:18}}>✕</button>
        </div>
        <div style={{overflowY:"auto",padding:"16px 20px",flex:1}}>{inner}</div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// ANNOTATABLE TEXT — select any word/sentence to attach a note; click a
// highlighted phrase to read it back. Used for long-form fields (summaries,
// history, method/results/discussion, notebook entries).
// ═══════════════════════════════════════════════════════════════════════════════
function AnnotatableText({text,anns,entryType,entryId,field,username,onAdd,onRemove,accent,style,tag:Tag="p",placeholder}) {
  const ref=useRef();
  const [pending,setPending]=useState(null);
  const [draft,setDraft]=useState("");
  const [saving,setSaving]=useState(false);
  const [openAnn,setOpenAnn]=useState(null);

  const capture=()=>{
    setTimeout(()=>{
      const sel=window.getSelection&&window.getSelection();
      if(!sel||sel.isCollapsed)return;
      const anchor=sel.anchorNode,focus=sel.focusNode;
      if(!ref.current||!anchor||!focus)return;
      if(!ref.current.contains(anchor)||!ref.current.contains(focus))return;
      const str=sel.toString().trim();
      if(!str||str.length<2||str.length>300)return;
      setPending(str);setDraft("");
    },10);
  };

  const relevant=(anns||[]).filter(a=>a.entry_type===entryType&&String(a.entry_id)===String(entryId)&&a.field===field);
  const segments=buildAnnotatedSegments(text||"",relevant);

  const saveNote=async()=>{
    if(!draft.trim())return;
    setSaving(true);
    await onAdd({entry_type:entryType,entry_id:String(entryId),field,match_text:pending,note:draft.trim(),username});
    setSaving(false);setPending(null);setDraft("");
  };

  if(!text) return <Tag style={style}><span style={{color:C.faint,fontStyle:"italic"}}>{placeholder||"—"}</span></Tag>;

  return (
    <div>
      <Tag ref={ref} onMouseUp={capture} onTouchEnd={capture} style={{...style,cursor:"text"}}>
        {segments.map((seg,i)=>seg.ann
          ? <mark key={i} onClick={()=>setOpenAnn(seg.ann)} title="Click to read the note" style={{background:accent+"2a",color:"inherit",borderBottom:`2px solid ${accent}99`,cursor:"pointer",padding:"0 1px",borderRadius:2}}>{seg.text}</mark>
          : <span key={i}>{seg.text}</span>
        )}
      </Tag>
      {pending&&(
        <div className="fade-in" style={{marginTop:8,background:C.surface,border:`1px solid ${accent}40`,borderRadius:7,padding:"10px 12px",display:"flex",flexDirection:"column",gap:8}}>
          <div style={{fontFamily:mono,fontSize:10,color:C.muted}}>Note on: <span style={{color:accent,fontStyle:"italic"}}>"{pending}"</span></div>
          <Textarea value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Add your note…" rows={2}/>
          <div style={{display:"flex",gap:8}}>
            <Btn onClick={saveNote} accent={accent} small disabled={!draft.trim()||saving}>{saving?"Saving…":"Save note"}</Btn>
            <Btn onClick={()=>{setPending(null);setDraft("");}} accent={C.muted} small outlined>Cancel</Btn>
          </div>
        </div>
      )}
      {openAnn&&(
        <div onClick={()=>setOpenAnn(null)} style={{position:"fixed",inset:0,zIndex:350,background:"#000000aa",display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
          <div onClick={e=>e.stopPropagation()} className="fade-up" style={{background:C.panel,border:`1px solid ${accent}55`,borderRadius:10,padding:16,maxWidth:380,width:"100%"}}>
            <div style={{fontFamily:mono,fontSize:10,color:accent,textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:6}}>Note on "{openAnn.match_text}"</div>
            <p style={{fontFamily:mono,fontSize:13,color:C.text,lineHeight:1.7,whiteSpace:"pre-wrap"}}>{openAnn.note}</p>
            <div style={{fontFamily:mono,fontSize:9,color:C.faint,marginTop:10}}>{openAnn.username?`— ${openAnn.username}`:""}{openAnn.created_at?` · ${new Date(openAnn.created_at).toLocaleDateString()}`:""}</div>
            <div style={{display:"flex",gap:8,marginTop:12,justifyContent:"flex-end"}}>
              <Btn onClick={()=>{onRemove(openAnn.id);setOpenAnn(null);}} accent={C.red} small outlined>Delete note</Btn>
              <Btn onClick={()=>setOpenAnn(null)} accent={accent} small>Close</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// PERIODIC TABLE MODULE
// ═══════════════════════════════════════════════════════════════════════════════
function ElementTile({el,selected,dimmed,onClick,size=42,view}){
  const [h,setH]=useState(false);
  const col=ELEM_CAT[el.cat]||"#666";const active=selected||h;
  const tileStyle={width:size,height:size,borderRadius:3,background:active?col+"28":C.panel,border:`1px solid ${selected?col:active?col+"88":C.border}`,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",cursor:"pointer",transition:"all 0.1s",opacity:dimmed?0.18:1,boxShadow:selected?`0 0 12px ${col}55`:"none",flexShrink:0};
  if(view){
    // Sphere diameter is proportional to the value (or to its square root with areaScale); the largest value nearly fills the tile.
    const value=view.values[el.n];
    const sphere=value?Math.round((size-6)*(view.areaScale?Math.sqrt(value/view.max):value/view.max)):0;
    return <div onClick={()=>onClick(el)} onMouseEnter={()=>setH(true)} onMouseLeave={()=>setH(false)} title={value?`${el.name}: ${value} ${view.unit}`:`${el.name}: no value`} style={{...tileStyle,position:"relative",overflow:"hidden"}}>
      {value&&<div style={{position:"absolute",left:"50%",top:"50%",width:sphere,height:sphere,transform:"translate(-50%,-50%)",borderRadius:"50%",background:`radial-gradient(circle at 35% 30%, ${col}, ${col}88 55%, ${col}33)`}}/>}
      <div style={{position:"absolute",top:2,left:0,right:0,textAlign:"center",fontFamily:mono,fontSize:7,color:value?C.text:C.faint,lineHeight:1,textShadow:`0 0 3px ${C.bg}`}}>{value||"—"}</div>
      <div style={{position:"relative",fontFamily:serif,fontSize:12,color:value?C.text:C.muted,fontWeight:700,lineHeight:1,textShadow:`0 0 3px ${C.bg}`}}>{el.sym}</div>
    </div>;
  }
  return <div onClick={()=>onClick(el)} onMouseEnter={()=>setH(true)} onMouseLeave={()=>setH(false)} style={tileStyle}>
    <div style={{fontFamily:mono,fontSize:7,color:col,opacity:0.75,lineHeight:1}}>{el.n}</div>
    <div style={{fontFamily:serif,fontSize:12,color:active?col:C.text,fontWeight:700,lineHeight:1}}>{el.sym}</div>
    <div style={{fontFamily:mono,fontSize:6,color:C.muted,lineHeight:1,marginTop:1,maxWidth:size-4,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",textAlign:"center"}}>{el.name.length>6?el.sym:el.name}</div>
  </div>;
}

function ElementPanel({el,dbEntries,reports,notes,onNavigate,onClose,username}) {
  const col=ELEM_CAT[el.cat]||C.blue;
  const [tab,setTab]=useState("info");
  const [userNote,setUserNote]=useLS(`elem-note-${el.n}`,"");
  const [editNote,setEditNote]=useState(false);
  const [noteDraft,setNoteDraft]=useState("");
  const [override,setOverride]=useLS(`elem-override-${el.n}`,{});
  const [suggest,setSuggest]=useState(null); // save-time link suggestions popup
  // All element data is manually entered (e.g. from PubChem) — no AI auto-fill for the Periodic Table.
  const [ptFields,setPtFields]=useLS("priabora-pt-fields",DEFAULT_PT_FIELDS);
  const [showFields,setShowFields]=useState(false);
  const ptIds=Array.isArray(override.fields)?override.fields:ptFields.filter(f=>f.standard).map(f=>f.id);
  const visibleFields=(kind,tab)=>ptFields.filter(f=>f.kind===kind&&f.tab===tab&&ptIds.includes(f.id));
  const setElementFields=fields=>{setOverride(p=>({...p,fields}));logActivity("table","edited",`${el.name} — fields`,username);};
  const resetToStandardFields=()=>{setOverride(p=>{const n={...p};delete n.fields;return n;});logActivity("table","edited",`${el.name} — fields`,username);};
  const getField=k=>override[k];
  const textOf=v=>Array.isArray(v)?v.join(", "):(v||"");
  const saveField=(k,v)=>{
    const before=textOf(override[k]);
    setOverride(p=>({...p,[k]:v}));logActivity("table","edited",`${el.name} — ${ptFields.find(f=>f.id===k)?.label||k}`,username);
    offerLinks(before,textOf(v));
  };
  const joinArr=a=>(a||[]).join(", ");
  const splitArr=v=>v.split(",").map(s=>s.trim()).filter(Boolean);
  const emptyHint=t=><span style={{color:C.faint,fontStyle:"italic",fontFamily:mono,fontSize:11}}>{t}</span>;
  // One text section on the Props/Chem tabs. Built-ins with a `render` keep their
  // special display (pills, bullet list, compound tiles, group callout).
  const renderSection=f=>{
    const fc=f.color||col;
    if(f.render==="group") return <EditableText key={f.id} value={getField("group")||""} onSave={v=>saveField("group",v)} placeholder="Click to add group name…"
      renderDisplay={v=>v?<><div style={{fontFamily:mono,fontSize:9,color:col,textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:3}}>Group</div><div style={{fontFamily:serif,fontSize:13,color:C.text}}>{v}</div></>:<span style={{fontFamily:mono,fontSize:11,color:C.faint,fontStyle:"italic"}}>Click to add group…</span>}
      style={{background:col+"10",border:`1px solid ${col}25`,borderRadius:7,padding:"11px 13px"}}/>;
    let body;
    if(f.render==="pills") body=<EditableText value={joinArr(getField(f.id))} onSave={v=>saveField(f.id,splitArr(v))} placeholder="e.g. +1, +2, -1"
      renderDisplay={v=>{const arr=splitArr(v||"");return arr.length?<div style={{display:"flex",gap:5,flexWrap:"wrap"}}>{arr.map((s,i)=><Pill key={i} label={s} color={fc} small/>)}</div>:emptyHint("Click to add oxidation states…");}}/>;
    else if(f.render==="uses") body=<EditableText value={joinArr(getField(f.id))} onSave={v=>saveField(f.id,splitArr(v))} placeholder="e.g. water treatment, alloys…" multiline
      renderDisplay={v=>{const arr=splitArr(v||"");return arr.length?arr.map((u,i)=><div key={i} style={{fontFamily:mono,fontSize:11,color:C.muted,paddingLeft:10,borderLeft:`2px solid ${fc}44`,marginBottom:5}}>▸ {u}</div>):emptyHint("Click to add uses…");}}/>;
    else if(f.render==="compounds") body=<EditableText value={joinArr(getField(f.id))} onSave={v=>saveField(f.id,splitArr(v))} placeholder="e.g. NaCl, CO2…"
      renderDisplay={v=>{const arr=splitArr(v||"");return arr.length?<div style={{display:"flex",flexWrap:"wrap",gap:6}}>{arr.map((c,i)=><div key={i} style={{background:fc+"12",border:`1px solid ${fc}25`,borderRadius:6,padding:"7px 11px",fontFamily:mono,fontSize:11,color:C.muted}}>{c}</div>)}</div>:emptyHint("Click to add common compounds…");}}/>;
    else body=<EditableText tag="p" value={getField(f.id)||""} onSave={v=>saveField(f.id,v)} multiline placeholder={f.placeholder||`Click to add ${f.label.toLowerCase()}…`}
      style={{fontFamily:mono,fontSize:11,color:C.muted,lineHeight:1.8,borderLeft:`3px solid ${fc}44`,paddingLeft:12}}/>;
    return <div key={f.id}><SLabel accent={fc}>{f.label}</SLabel>{body}</div>;
  };
  const escapeRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  const {aliases:elemAliases,setAliases:setElemAliases}=useContext(ElementsContext);
  const myAliases=elementAliases(el,elemAliases);
  const saveAliases=v=>{setElemAliases(p=>({...p,[el.n]:splitArr(v)}));logActivity("table","edited",`${el.name} — other names`,username);};
  const nameRes=[el.name,...myAliases.filter(a=>a.trim().length>=MIN_ALIAS_MATCH)].map(n=>new RegExp(`\\b${escapeRe(n.trim())}\\b`,"i"));
  // Symbol match: not embedded inside a longer word (e.g. "Li" inside "Literature" or "alkaLI"),
  // but still matches formula-style concatenation like "LiCl" or "Li2CO3".
  const symRe=new RegExp(`(?<![A-Za-z])${escapeRe(el.sym)}(?![a-z])`);
  const matches=t=>t&&(nameRes.some(re=>re.test(t))||symRe.test(t));
  // Links: confirmed = stored on the other entry (its linkedElements) or on this
  // element (priabora-elem-links); suggested = live mentions not yet linked/ignored.
  const {links:elemLinks,setLinks:setElemLinks}=useContext(ElementsContext);
  const myLinks=elemLinks[el.n]||{};
  const ignored=myLinks.ignored||[];
  const updateMyLinks=fn=>setElemLinks(p=>({...p,[el.n]:fn(p[el.n]||{})}));
  const linkedTo=(x,key)=>(x.linkedElements||[]).includes(el.n)||(myLinks[key]||[]).includes(x.id);
  const linkedDb=dbEntries.filter(e=>linkedTo(e,"db"));
  const linkedReports=reports.filter(r=>linkedTo(r,"reports"));
  const linkedNotes=notes.filter(n=>linkedTo(n,"notes"));
  const linkedEls=ELEMENTS.filter(x=>x.n!==el.n&&((myLinks.elements||[]).includes(x.n)||(elemLinks[x.n]?.elements||[]).includes(el.n)));
  const linkedItems=[...linkedDb.map(linkItem.db),...linkedReports.map(linkItem.reports),...linkedNotes.map(linkItem.notebook),...linkedEls.map(linkItem.table)];
  const isLinkedOrIgnored=item=>ignored.includes(linkKey(item))||linkedItems.some(l=>linkKey(l)===linkKey(item));
  const dbMentionTexts=e=>[e.name,(e.aliases||[]).join(" "),e.summary,e.history,e.generalInfo,...Object.values(e.sections||{}),(e.tags||[]).join(" ")];
  const suggestedItems=[
    ...dbEntries.filter(e=>dbMentionTexts(e).some(matches)).map(linkItem.db),
    ...reports.filter(r=>reportTexts(r).some(matches)).map(linkItem.reports),
    ...notes.filter(n=>noteTexts(n).some(matches)).map(linkItem.notebook),
  ].filter(i=>!isLinkedOrIgnored(i));
  const LINK_KEY_FOR={db:"db",reports:"reports",notebook:"notes",table:"elements"};
  const linkOne=item=>{updateMyLinks(l=>({...l,[LINK_KEY_FOR[item.type]]:uniq([...(l[LINK_KEY_FOR[item.type]]||[]),item.id])}));logActivity("table","edited",`${el.name} — linked ${item.title}`,username);};
  const ignoreOne=item=>updateMyLinks(l=>({...l,ignored:uniq([...(l.ignored||[]),linkKey(item)])}));
  // After a field is saved: if the new text mentions entries/elements the old text
  // didn't (and they aren't already linked or ignored), offer them in the popup.
  const offerLinks=(before,after)=>{
    if(!after.trim())return;
    const fresh=(list,key)=>{const was=new Set(entriesMentionedIn(list,key,null,before).map(x=>x.id));return entriesMentionedIn(list,key,null,after).filter(x=>!was.has(x.id));};
    const wasEls=new Set(elementsMentionedIn(elemAliases,before).map(x=>x.n));
    const s={
      db:fresh(dbEntries,"name").filter(e=>!isLinkedOrIgnored(linkItem.db(e))),
      rep:fresh(reports,"title").filter(r=>!isLinkedOrIgnored(linkItem.reports(r))),
      nt:fresh(notes,"title").filter(n=>!isLinkedOrIgnored(linkItem.notebook(n))),
      els:elementsMentionedIn(elemAliases,after).filter(x=>x.n!==el.n&&!wasEls.has(x.n)&&!isLinkedOrIgnored(linkItem.table(x))),
    };
    if(s.db.length+s.rep.length+s.nt.length+s.els.length)setSuggest(s);
  };
  const confirmSuggested=sel=>{
    updateMyLinks(l=>({...l,db:uniq([...(l.db||[]),...sel.db]),reports:uniq([...(l.reports||[]),...sel.reports]),notes:uniq([...(l.notes||[]),...sel.notes]),elements:uniq([...(l.elements||[]),...sel.elements])}));
    setSuggest(null);
  };
  useEffect(()=>{ setTab("info"); },[el.n]);
  const TABS=[{id:"info",label:"Props"},{id:"chem",label:"Chem"},{id:"links",label:`Links (${linkedItems.length})${suggestedItems.length?` +${suggestedItems.length}`:""}`},{id:"notes",label:"Notes"}];
  return (
    <div style={{display:"flex",flexDirection:"column",height:"100%",overflow:"hidden"}}>
      {suggest&&<LinkSuggestModal title={`Link ${el.name} to these?`} elements={suggest.els} dbEntries={suggest.db} reports={suggest.rep} notes={suggest.nt}
        allDbEntries={dbEntries.filter(e=>!linkedDb.includes(e))} allReports={reports.filter(r=>!linkedReports.includes(r))} allNotes={notes.filter(n=>!linkedNotes.includes(n))}
        excludeElements={[el.n,...linkedEls.map(x=>x.n)]} onConfirm={confirmSuggested} onSkip={()=>setSuggest(null)}/>}
      <div style={{padding:"16px 18px 12px",borderBottom:`1px solid ${C.border}`,flexShrink:0,background:`linear-gradient(135deg,${col}0a 0%,transparent 55%)`}}>
        {onClose&&<button onClick={onClose} style={{float:"right",background:"none",border:"none",color:C.muted,fontSize:20,lineHeight:1,padding:"0 0 8px 8px"}}>✕</button>}
        <div style={{display:"flex",alignItems:"flex-start",gap:12}}>
          <div style={{width:62,height:62,borderRadius:7,border:`2px solid ${col}55`,background:col+"18",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",flexShrink:0,boxShadow:`0 0 16px ${col}22`}}>
            <div style={{fontFamily:mono,fontSize:9,color:col,opacity:0.8}}>{el.n}</div>
            <div style={{fontFamily:serif,fontSize:24,color:col,fontWeight:700,lineHeight:1}}>{el.sym}</div>
            <div style={{fontFamily:mono,fontSize:8,color:C.muted}}>{el.mass}</div>
          </div>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontFamily:serif,fontSize:18,color:C.text,fontWeight:700}}>{el.name}</div>
            <EditableText value={joinArr(myAliases)} onSave={saveAliases} placeholder="Other names, comma-separated…"
              renderDisplay={v=>v?<span><span style={{color:C.faint,fontStyle:"italic"}}>aka </span>{splitArr(v).join(" · ")}</span>:<span style={{color:C.faint,fontStyle:"italic"}}>+ other names</span>}
              style={{fontFamily:mono,fontSize:10,color:C.muted,marginTop:1}}/>
            <div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:4}}>
              <Pill label={ELEM_CAT_LABELS[el.cat]||el.cat} color={col} small/>
              <Pill label={`Period ${[8,9].includes(el.period)?el.period===8?"6":"7":el.period}`} color={C.muted} small/>
              <button onClick={()=>setShowFields(s=>!s)} style={{background:showFields?col+"20":"none",border:`1px solid ${showFields?col+"55":C.border}`,borderRadius:3,color:showFields?col:C.muted,padding:"2px 7px",fontFamily:mono,fontSize:10,fontWeight:500,letterSpacing:"0.04em"}}>⚙ Fields</button>
            </div>
            <EditableText value={getField("keyFact")||""} onSave={v=>saveField("keyFact",v)} placeholder="Click to add a key fact…" multiline
              renderDisplay={v=>v?<>💡 {v}</>:<span style={{fontStyle:"italic",color:C.faint}}>Click to add a key fact…</span>}
              style={{marginTop:8,fontFamily:mono,fontSize:10,color:C.muted,lineHeight:1.6,background:col+"0c",border:`1px solid ${col}20`,borderRadius:5,padding:"5px 9px"}}/>
          </div>
        </div>
      </div>
      <div style={{display:"flex",borderBottom:`1px solid ${C.border}`,flexShrink:0}}>
        {TABS.map(t=><button key={t.id} onClick={()=>setTab(t.id)} style={{flex:1,background:"none",border:"none",borderBottom:`2px solid ${tab===t.id?col:"transparent"}`,color:tab===t.id?col:C.muted,padding:"10px 4px",fontFamily:mono,fontSize:10,fontWeight:500,transition:"all 0.12s"}}>{t.label}</button>)}
      </div>
      <div style={{flex:1,overflowY:"auto",padding:"14px 16px"}}>
        {showFields&&<div className="fade-up" style={{marginBottom:14,padding:"12px 14px",background:col+"0a",border:`1px solid ${col}33`,borderRadius:8}}>
          <SLabel accent={col}>Fields for {el.name}</SLabel>
          <FieldPicker defs={ptFields} setDefs={setPtFields} ids={ptIds} following={!Array.isArray(override.fields)} onChange={setElementFields} onUseStandard={resetToStandardFields} groups={PT_FIELD_GROUPS} noun="element" accent={col}/>
        </div>}
        {tab==="info"&&<div className="fade-up" style={{display:"flex",flexDirection:"column",gap:12}}>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:7}}>
            <div style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:6,padding:"8px 10px"}}>
              <div style={{fontFamily:mono,fontSize:8,color:C.muted,textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:2}}>Atomic Mass</div>
              <div style={{fontFamily:mono,fontSize:11,color:C.text,fontWeight:500}}>{el.mass} u</div>
            </div>
            {visibleFields("prop","info").map(({id:key,label})=>(
              <div key={key} style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:6,padding:"8px 10px"}}>
                <div style={{fontFamily:mono,fontSize:8,color:C.muted,textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:2}}>{label}</div>
                <EditableText value={getField(key)||""} onSave={v=>saveField(key,v)} placeholder="—" style={{fontFamily:mono,fontSize:11,color:C.text,fontWeight:500}}/>
              </div>
            ))}
          </div>
          {visibleFields("section","info").map(renderSection)}
        </div>}
        {tab==="chem"&&<div className="fade-up" style={{display:"flex",flexDirection:"column",gap:14}}>
          {visibleFields("section","chem").map(renderSection)}
        </div>}
        {tab==="links"&&<div className="fade-up">
          <LinksBrowser linked={linkedItems} suggested={suggestedItems} onNavigate={onNavigate} onLink={linkOne} onIgnore={ignoreOne} canEdit accent={col} name={el.name}/>
        </div>}
        {tab==="notes"&&<div className="fade-up" style={{display:"flex",flexDirection:"column",gap:10}}>
          <p style={{fontFamily:mono,fontSize:10,color:C.muted,lineHeight:1.6}}>Personal notes for {el.name} — saved automatically.</p>
          {!editNote?(<>{userNote?<div style={{background:C.surface,border:`1px solid ${C.border}`,borderLeft:`3px solid ${col}`,borderRadius:7,padding:12,fontFamily:mono,fontSize:11,color:C.muted,lineHeight:1.8,whiteSpace:"pre-wrap"}}>{userNote}</div>:<div style={{fontFamily:mono,fontSize:11,color:C.faint,fontStyle:"italic",padding:"8px 0"}}>No notes yet.</div>}<Btn onClick={()=>{setNoteDraft(userNote);setEditNote(true);}} accent={col} small full>{userNote?"Edit notes":"+ Add notes"}</Btn></>):(
            <><Textarea value={noteDraft} onChange={e=>setNoteDraft(e.target.value)} placeholder={`Notes about ${el.name}…`} rows={7}/><div style={{display:"flex",gap:8}}><Btn onClick={()=>{setUserNote(noteDraft);setEditNote(false);logActivity("table","edited",`${el.name} — notes`,username);}} accent={col} small>Save</Btn><Btn onClick={()=>setEditNote(false)} accent={C.muted} small>Cancel</Btn></div></>
          )}
        </div>}
      </div>
    </div>
  );
}

function PeriodicTableModule({dbEntries,reports,notes,onNavigate,openElementN,onOpened,username}) {
  const [selected,setSelected]=useState(null);
  const [filterCat,setFilterCat]=useState(null);
  const [search,setSearch]=useState("");
  const [showPanel,setShowPanel]=useState(false);
  const [viewKey,setViewKey]=useState(null);
  const view=TABLE_VIEWS[viewKey];
  const isMobile=useIsMobile();
  const handleSelect=el=>{setSelected(el);setShowPanel(true);};
  useEffect(()=>{
    if(openElementN==null)return;
    const el=ELEMENTS.find(e=>e.n===openElementN);
    if(el)handleSelect(el);
    onOpened&&onOpened();
  },[openElementN]);
  const TILE=isMobile?32:42, GAP=isMobile?2:3;
  const allGroups=Array.from({length:18},(_,i)=>i+1);
  const mainRows=[1,2,3,4,5,6,7];
  const seriesRows=[8,9];
  const {aliases:elemAliases}=useContext(ElementsContext);
  const matchSearch=el=>{const q=search.toLowerCase();return !q||el.name.toLowerCase().includes(q)||el.sym.toLowerCase().includes(q)||String(el.n).includes(q)||elementAliases(el,elemAliases).some(a=>a.toLowerCase().includes(q));};
  const dim=el=>(filterCat?el.cat!==filterCat:false)||!matchSearch(el);
  const renderTile=(period,group)=>{const el=EGRID[period]?.[group];if(!el)return <div key={`${period}-${group}`} style={{width:TILE,height:TILE,flexShrink:0}}/>;return <ElementTile key={el.n} el={el} selected={selected?.n===el.n} dimmed={dim(el)} onClick={handleSelect} size={TILE} view={view}/>;};
  const panelContent = selected ? <ElementPanel key={selected.n} el={selected} dbEntries={dbEntries} reports={reports} notes={notes} onNavigate={onNavigate} onClose={isMobile?()=>setShowPanel(false):null} username={username}/> : null;

  return (
    <div style={{display:"flex",height:"100%",gap:16,minHeight:0,overflow:"hidden"}}>
      {/* Table side */}
      <div style={{flex:1,minWidth:0,display:"flex",flexDirection:"column",gap:10,overflowY:"auto"}}>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search element…"
            style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:6,padding:"9px 13px",color:C.text,fontFamily:mono,fontSize:12,flex:1,minWidth:0}}/>
          {(search||filterCat)&&<Btn onClick={()=>{setSearch("");setFilterCat(null);}} accent={C.muted} small>Clear</Btn>}
          <div style={{display:"flex",gap:8,flexShrink:0,whiteSpace:"nowrap"}}>
            {Object.entries(TABLE_VIEWS).map(([key,v])=><Btn key={key} onClick={()=>setViewKey(viewKey===key?null:key)} small outlined={viewKey!==key}>{v.label}</Btn>)}
          </div>
        </div>
        <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>
          {Object.entries(ELEM_CAT).map(([key,col])=>(
            <button key={key} onClick={()=>setFilterCat(filterCat===key?null:key)} style={{background:filterCat===key?col+"25":C.surface,border:`1px solid ${filterCat===key?col+"66":C.border}`,borderRadius:4,color:filterCat===key?col:C.muted,padding:"4px 8px",fontFamily:mono,fontSize:9,fontWeight:500,display:"flex",alignItems:"center",gap:4,transition:"all 0.12s"}}>
              <span style={{width:6,height:6,borderRadius:"50%",background:col,display:"inline-block",flexShrink:0}}/>
              {ELEM_CAT_LABELS[key]}
            </button>
          ))}
        </div>
        <div style={{overflowX:"auto",paddingBottom:4}}>
          <div style={{display:"inline-block"}}>
            <div style={{display:"flex",gap:GAP,marginBottom:GAP,paddingLeft:TILE+GAP+2}}>
              {allGroups.map(g=><div key={g} style={{width:TILE,textAlign:"center",fontFamily:mono,fontSize:7,color:C.faint,flexShrink:0}}>{g}</div>)}
            </div>
            {mainRows.map(period=>(
              <div key={period} style={{display:"flex",gap:GAP,marginBottom:GAP,alignItems:"center"}}>
                <div style={{width:TILE,textAlign:"right",paddingRight:4,fontFamily:mono,fontSize:8,color:C.faint,flexShrink:0}}>{period}</div>
                {allGroups.map(group=>{
                  if((period===6&&group===3)||(period===7&&group===3)){const col2=period===6?"#f59e0b":"#84cc16";return<div key={group} style={{width:TILE,height:TILE,borderRadius:3,border:`1px dashed ${col2}33`,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:mono,fontSize:6,color:col2,opacity:0.4,flexShrink:0}}>{period===6?"57–71":"89–103"}</div>;}
                  return renderTile(period,group);
                })}
              </div>
            ))}
            <div style={{height:8}}/>
            {seriesRows.map(period=>(
              <div key={period} style={{display:"flex",gap:GAP,marginBottom:GAP,alignItems:"center"}}>
                <div style={{width:TILE,textAlign:"right",paddingRight:4,fontFamily:mono,fontSize:8,color:C.faint,flexShrink:0}}>{period===8?"La":"Ac"}</div>
                <div style={{width:TILE*2+GAP,flexShrink:0}}/>
                {renderTile(period===8?6:7,3)}
                {Array.from({length:14},(_,i)=>i+4).map(group=>renderTile(period,group))}
                <div style={{width:TILE,flexShrink:0}}/>
              </div>
            ))}
          </div>
        </div>
        <div style={{fontFamily:mono,fontSize:10,color:view?C.muted:C.faint,textAlign:"center",padding:"4px 0"}}>{view?view.caption:"Tap any element to explore it."}</div>
      </div>

      {/* Desktop: fixed right panel — only shown once an element is selected */}
      {!isMobile&&selected&&(
        <div style={{width:290,flexShrink:0,background:C.surface,border:`1px solid ${C.border}`,borderRadius:10,overflow:"hidden",display:"flex",flexDirection:"column"}}>
          {panelContent}
        </div>
      )}

      {/* Mobile: sheet */}
      {isMobile&&showPanel&&selected&&(
        <Sheet open={showPanel} onClose={()=>setShowPanel(false)} title={`${selected.sym} — ${selected.name}`}>
          <ElementPanel key={selected.n} el={selected} dbEntries={dbEntries} reports={reports} notes={notes} onNavigate={onNavigate} username={username}/>
        </Sheet>
      )}
    </div>
  );
}

// ── Chip picker: toggle existing options + create new ones inline ────────────
function ChipPicker({options,selected,onToggle,onAddNew,color}){
  const [adding,setAdding]=useState(false);
  const [draft,setDraft]=useState("");
  const submit=()=>{ if(draft.trim()){ onAddNew(draft.trim()); setDraft(""); setAdding(false);} };
  return (
    <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}>
      {options.map(o=>{const on=selected.includes(o.id);return(
        <button key={o.id} onClick={()=>onToggle(o.id)} style={{background:on?(o.color||color)+"25":C.surface,border:`1px solid ${on?(o.color||color)+"66":C.border}`,borderRadius:5,color:on?(o.color||color):C.muted,padding:"6px 10px",fontFamily:mono,fontSize:10,fontWeight:500,transition:"all 0.12s"}}>{o.label}</button>
      );})}
      {!adding?<button onClick={()=>setAdding(true)} style={{background:"none",border:`1px dashed ${C.border}`,borderRadius:5,color:C.muted,padding:"6px 10px",fontFamily:mono,fontSize:10}}>+ New</button>:
      <span style={{display:"flex",gap:4}}>
        <input autoFocus value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();submit();}if(e.key==="Escape"){setAdding(false);setDraft("");}}} placeholder="Name…"
          style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:5,padding:"6px 8px",color:C.text,fontFamily:mono,fontSize:10,width:110}}/>
        <button onClick={submit} style={{background:C.blue+"20",border:`1px solid ${C.blue}55`,borderRadius:5,color:C.blue,padding:"6px 10px",fontFamily:mono,fontSize:10}}>Add</button>
      </span>}
    </div>
  );
}
// ── Field picker (DB entries + Periodic Table elements) ──────────────────────
// Choose which fields this item shows, and (behind "Edit standard fields") which
// ones are on by default for every item that follows the standard set. "+ New"
// creates a custom field. `groups` splits the chips into rows: {label, kind, tab?}
// — tab is only used by the Periodic Table (which panel tab the field sits on).
const DB_FIELD_GROUPS=[{label:"Properties",kind:"prop"},{label:"Text sections",kind:"section"}];
function FieldPicker({defs,setDefs,ids,following,onChange,onUseStandard,groups,noun="entry",accent=C.blue}){
  const [managing,setManaging]=useState(false);
  const inGroup=g=>f=>f.kind===g.kind&&(!g.tab||f.tab===g.tab);
  const toggle=id=>onChange(ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]);
  const toggleStandard=id=>setDefs(p=>p.map(f=>f.id===id?{...f,standard:!f.standard}:f));
  // Creates the field (or reuses one with the same name, ignoring case and extra
  // spaces, so it can't be doubled up) and returns its id.
  const norm=normName;
  const addField=(rawLabel,g,standard)=>{
    const label=rawLabel.trim().replace(/\s+/g," ");
    const existing=defs.find(f=>f.kind===g.kind&&norm(f.label)===norm(label));
    if(existing)return existing.id;
    const id=newFieldId();
    const color=g.kind==="section"?CAT_PALETTE[defs.filter(f=>f.kind==="section").length%CAT_PALETTE.length]:undefined;
    setDefs(p=>[...p,{id,label,kind:g.kind,...(g.tab?{tab:g.tab}:{}),standard,...(color?{color}:{})}]);
    return id;
  };
  const addHere=g=>label=>{const id=addField(label,g,false);if(!ids.includes(id))onChange([...ids,id]);};
  const addStandard=g=>label=>{const id=addField(label,g,true);setDefs(p=>p.map(f=>f.id===id?{...f,standard:true}:f));};
  const sub=t=><div style={{fontFamily:mono,fontSize:9,color:C.muted,textTransform:"uppercase",letterSpacing:"0.08em",margin:"8px 0 5px"}}>{t}</div>;
  return (
    <div>
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:4}}>
        <span style={{fontFamily:mono,fontSize:10,color:C.faint}}>{following?"Following the standard fields":`Custom fields for this ${noun}`}</span>
        {!following&&<Btn onClick={onUseStandard} accent={accent} small outlined>Use standard fields</Btn>}
        <Btn onClick={()=>setManaging(m=>!m)} accent={accent} small outlined>{managing?"Done":"⚙ Edit standard fields"}</Btn>
      </div>
      {managing&&<div style={{marginTop:6,padding:"10px 12px",background:C.surface,border:`1px solid ${accent}33`,borderRadius:7}}>
        <div style={{fontFamily:mono,fontSize:10,color:C.muted,lineHeight:1.6}}>Lit fields are standard: every {noun} following the standard fields shows them{noun==="entry"?", including new entries":""}. Hiding a field never deletes what's written in it.</div>
        {groups.map(g=>{const opts=defs.filter(inGroup(g));return <div key={g.label}>{sub(`Standard ${g.label.toLowerCase()}`)}<ChipPicker options={opts} selected={opts.filter(f=>f.standard).map(f=>f.id)} onToggle={toggleStandard} onAddNew={addStandard(g)} color={accent}/></div>;})}
      </div>}
      {groups.map(g=><div key={g.label}>{sub(`${g.label} on this ${noun}`)}<ChipPicker options={defs.filter(inGroup(g))} selected={ids} onToggle={toggle} onAddNew={addHere(g)} color={accent}/></div>)}
    </div>
  );
}
// ── Link list editor ──────────────────────────────────────────────────────────
function LinkListEditor({links,onChange}){
  const add=()=>onChange([...links,{id:Date.now()+Math.random(),url:"",label:""}]);
  const upd=(id,patch)=>onChange(links.map(l=>l.id===id?{...l,...patch}:l));
  const rm=id=>onChange(links.filter(l=>l.id!==id));
  return (
    <div style={{display:"flex",flexDirection:"column",gap:6}}>
      {links.map(l=>(
        <div key={l.id} style={{display:"flex",gap:6}}>
          <Input value={l.label} onChange={e=>upd(l.id,{label:e.target.value})} placeholder="Label…" style={{width:110}}/>
          <Input value={l.url} onChange={e=>upd(l.id,{url:e.target.value})} placeholder="https://…" style={{flex:1}}/>
          <button onClick={()=>rm(l.id)} style={{background:"none",border:"none",color:C.faint,fontSize:14,padding:"0 6px"}}>✕</button>
        </div>
      ))}
      <Btn onClick={add} accent={C.muted} small outlined>+ Add link</Btn>
    </div>
  );
}
// ── Photo picker (auto-compressed) ────────────────────────────────────────────
// Deletes photos' files from the "photos" storage bucket (fire-and-forget).
function removeStoredPhotos(photos){
  const paths=(photos||[]).map(p=>p.path).filter(Boolean);
  if(!paths.length)return;
  supabase.storage.from("photos").remove(paths)
    .then(({error})=>{ if(error) console.error("Photo delete failed",error); })
    .catch(e=>console.error("Photo delete failed",e));
}
// Photos that were in `before` but aren't in `after` (matched by id).
const droppedPhotos=(before,after)=>(before||[]).filter(p=>!(after||[]).some(q=>q.id===p.id));
// Opens a photo in a new tab. With a description, the tab is a small dark page
// showing the photo with its description underneath (a raw image link can't show
// text). That page is written on the spot, so refreshing the tab leaves it blank;
// the photo's own URL stays permanent.
function openPhoto(p){
  const src=p.url||p.dataUrl;
  const caption=(p.caption||"").trim();
  if(!caption){window.open(src,"_blank");return;}
  const w=window.open("","_blank");
  if(!w){window.open(src,"_blank");return;}
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(caption.slice(0,60))}</title>
<style>body{margin:0;background:${C.bg};color:${C.text};font-family:Georgia,serif;display:flex;flex-direction:column;align-items:center;gap:16px;padding:24px 16px}
img{max-width:100%;max-height:80vh;border-radius:8px;border:1px solid ${C.border}}p{max-width:720px;margin:0;font-size:15px;line-height:1.8;color:${C.muted};white-space:pre-wrap}</style>
</head><body><img src="${esc(src)}" alt=""><p>${esc(caption)}</p></body></html>`);
  w.document.close();
}
function PhotoPicker({photos,onChange,entryId}){
  const inputRef=useRef();
  const [uploading,setUploading]=useState(false);
  const addFiles=async(files)=>{
    setUploading(true);
    const uploaded=[];
    for(const f of Array.from(files)){
      try{
        const dataUrl=await resizeImageFile(f);
        const blob=await (await fetch(dataUrl)).blob();
        const path=`${entryId||"misc"}/${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
        const {error}=await supabase.storage.from("photos").upload(path,blob,{contentType:"image/jpeg"});
        if(error){console.error("Photo upload failed",error);continue;}
        const {data}=supabase.storage.from("photos").getPublicUrl(path);
        uploaded.push({id:Date.now()+Math.random(),url:data.publicUrl,path});
      }catch(e){console.error("Photo upload failed",e);}
    }
    onChange([...photos,...uploaded]);
    setUploading(false);
  };
  // Only removes it from the draft — the stored file is deleted when the entry is
  // saved (see removeStoredPhotos), so Cancel can still bring it back.
  const rm=id=>onChange(photos.filter(p=>p.id!==id));
  const setCaption=(id,caption)=>onChange(photos.map(p=>p.id===id?{...p,caption}:p));
  return (
    <div style={{display:"flex",flexDirection:"column",gap:8}}>
      {photos.map(p=>(
        <div key={p.id} style={{display:"flex",gap:10,alignItems:"flex-start"}}>
          <div style={{position:"relative",flexShrink:0}}>
            <img src={p.url||p.dataUrl} alt="" style={{width:74,height:74,objectFit:"cover",borderRadius:6,border:`1px solid ${C.border}`,display:"block"}}/>
            <button onClick={()=>rm(p.id)} style={{position:"absolute",top:-6,right:-6,background:C.bg,border:`1px solid ${C.border}`,borderRadius:"50%",width:18,height:18,color:C.faint,fontSize:10,lineHeight:1}}>✕</button>
          </div>
          <Textarea value={p.caption||""} onChange={e=>setCaption(p.id,e.target.value)} placeholder="Description… (shown with the photo when opened)" rows={3}/>
        </div>
      ))}
      <div>
        <button onClick={()=>inputRef.current.click()} disabled={uploading} style={{width:74,height:74,borderRadius:6,border:`1px dashed ${C.border}`,background:C.surface,color:C.muted,fontSize:uploading?11:20}}>{uploading?"…":"+"}</button>
      </div>
      <input ref={inputRef} type="file" accept="image/*" multiple style={{display:"none"}} onChange={e=>{if(e.target.files.length)addFiles(e.target.files);e.target.value="";}}/>
      <div style={{fontFamily:mono,fontSize:9,color:C.faint}}>Photos are compressed and stored in the cloud.</div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// DATABASE MODULE
// ═══════════════════════════════════════════════════════════════════════════════
function DatabaseModule({entries,setEntries,openId,onOpened,onNavigate,reports,notes,username,isAdmin,annotations,onAddAnnotation,onRemoveAnnotation}) {
  const {aliases:elemAliases,links:elemLinks}=useContext(ElementsContext);
  const [dbTab,setDbTab]=useState("entry"); // entry | links
  const [pendingSave,setPendingSave]=useState(null);
  const [suggestData,setSuggestData]=useState(null);
  const [manualLinkOpen,setManualLinkOpen]=useState(false);
  const [categories,setCategories]=useLS("priabora-categories",DEFAULT_CATEGORIES);
  const [subcategories,setSubcategories]=useLS("priabora-subcategories",[]);
  const [dbFields,setDbFields]=useLS("priabora-db-fields",DEFAULT_DB_FIELDS);
  const [search,setSearch]=useState("");const [filterCat,setFilterCat]=useState("All");
  const [selected,setSelected]=useState(null);const [showDetail,setShowDetail]=useState(false);
  const [mode,setMode]=useState("view"); // view | edit | new
  const [draft,setDraft]=useState(null);
  const [addingCat,setAddingCat]=useState(false);const [newCatDraft,setNewCatDraft]=useState("");
  const isMobile=useIsMobile();
  const del=id=>{
    const e=entries.find(x=>x.id===id);
    if(e?.lockedBy&&!isAdmin)return; // locked entries can't be deleted by non-admins
    setEntries(p=>p.filter(x=>x.id!==id));setSelected(null);setShowDetail(false);setMode("view");
    if(e){ logActivity("db","deleted",e.name,username); removeStoredPhotos(e.photos); }
  };
  const openEntry=e=>{setSelected(e);setMode("view");setShowDetail(true);setDbTab("entry");};
  useEffect(()=>{
    if(openId==null)return;
    const e=entries.find(x=>x.id===openId);
    if(e)openEntry(e);
    onOpened&&onOpened();
  },[openId]);
  const toggleLock=()=>{
    if(!isAdmin||!selected)return;
    const willLock=!selected.lockedBy;
    updateEntry(selected.id,{lockedBy:willLock?username:null},true);
    logActivity("db",willLock?"locked":"unlocked",selected.name,username);
  };
  const updateEntry=(id,patch,fromAdminLockAction)=>{
    const e=entries.find(x=>x.id===id);
    if(e?.lockedBy&&!isAdmin&&!fromAdminLockAction)return; // locked entries can't be edited by non-admins
    setEntries(p=>p.map(x=>x.id===id?{...x,...patch}:x));setSelected(p=>p&&p.id===id?{...p,...patch}:p);
  };
  const q=search.trim().toLowerCase();
  // When an entry turns up in search only because of an aka name or its formula,
  // returns that name so the card can say why it matched.
  const otherNameHit=e=>{
    if(!q||e.name.toLowerCase().includes(q))return null;
    const hit=(e.aliases||[]).find(a=>a.toLowerCase().includes(q));if(hit)return hit;
    const f=e.properties?.formula;return f&&f.toLowerCase().includes(q)?f:null;
  };
  const filtered=entries.filter(e=>{const mc=filterCat==="All"||getEntryCats(e).includes(filterCat);return mc&&(!q||e.name.toLowerCase().includes(q)||e.summary.toLowerCase().includes(q)||e.tags.some(t=>t.includes(q))||otherNameHit(e));});
  // Other entries that already use one of the draft's names (warned about, not blocked).
  const draftNorms=draft?[draft.name,...(draft.aliasesStr||"").split(",")].map(normName).filter(Boolean):[];
  const dupes=draft?entries.filter(e=>e.id!==draft.id&&entryNames(e).some(n=>draftNorms.includes(normName(n)))):[];

  const addCategory=()=>{const label=newCatDraft.trim();if(!label){setAddingCat(false);return;}if(!categories.some(c=>c.id===label)){const color=CAT_PALETTE[categories.length%CAT_PALETTE.length];setCategories(p=>[...p,{id:label,label,color}]);}setAddingCat(false);setNewCatDraft("");};

  const BLANK_DB_ENTRY=()=>({id:Date.now(),name:"",aliasesStr:"",summary:"",tagsStr:"",categories:[],subcategories:[],links:[],photos:[],history:"",generalInfo:"",properties:{},sections:{},fields:"standard",date:new Date().toISOString().split("T")[0],createdBy:username||"",lockedBy:null,status:"in-progress"});
  const startNew=()=>{setDraft(BLANK_DB_ENTRY());setSelected(null);setMode("new");setShowDetail(true);};
  const startEdit=()=>{setDraft({...selected,tagsStr:(selected.tags||[]).join(", "),aliasesStr:(selected.aliases||[]).join(", "),categories:getEntryCats(selected),subcategories:getEntrySubs(selected),links:selected.links||[],photos:selected.photos||[],properties:selected.properties||{},status:selected.status||"in-progress"});setMode("edit");};
  const toggleCat=id=>setDraft(d=>({...d,categories:d.categories.includes(id)?d.categories.filter(x=>x!==id):[...d.categories,id]}));
  const toggleSub=id=>setDraft(d=>({...d,subcategories:d.subcategories.includes(id)?d.subcategories.filter(x=>x!==id):[...d.subcategories,id]}));
  const addNewCategoryToDraft=label=>{if(!categories.some(c=>c.id===label)){const color=CAT_PALETTE[categories.length%CAT_PALETTE.length];setCategories(p=>[...p,{id:label,label,color}]);}setDraft(d=>d.categories.includes(label)?d:{...d,categories:[...d.categories,label]});};
  const addNewSubcategoryToDraft=label=>{if(!subcategories.some(s=>s.id===label)){setSubcategories(p=>[...p,{id:label,label}]);}setDraft(d=>d.subcategories.includes(label)?d:{...d,subcategories:[...d.subcategories,label]});};
  // Photos uploaded during this edit but never saved are deleted from storage.
  const cancelEdit=()=>{
    removeStoredPhotos(droppedPhotos(draft?.photos,mode==="edit"?selected?.photos:[]));
    setMode("view");if(!selected)setShowDetail(false);
  };
  const finalizeSave=saved=>{
    if(mode==="new"){setEntries(p=>[saved,...p]);setSelected(saved);logActivity("db","added",saved.name,username);}
    else{setEntries(p=>p.map(e=>e.id===saved.id?saved:e));removeStoredPhotos(droppedPhotos(selected?.photos,saved.photos));setSelected(saved);logActivity("db","edited",saved.name,username);}
    setMode("view");
  };
  const saveEntry=()=>{
    if(!draft.name.trim())return;
    const saved={...draft,tags:draft.tagsStr.split(",").map(t=>t.trim()).filter(Boolean),aliases:(draft.aliasesStr||"").split(",").map(a=>a.trim().replace(/\s+/g," ")).filter(Boolean)};
    delete saved.tagsStr; delete saved.aliasesStr; delete saved.category;
    const text=[saved.name,saved.aliases.join(" \n "),saved.summary,...visibleSectionTexts(saved,dbFields),(saved.tags||[]).join(" ")];
    const els=elementsMentionedIn(elemAliases,...text).filter(el=>!(saved.linkedElements||[]).includes(el.n));
    const dbM=entriesMentionedIn(entries,"name",saved.id,...text).filter(e=>!(saved.linkedDbIds||[]).includes(e.id));
    const repM=entriesMentionedIn(reports,"title",null,...text).filter(r=>!(saved.linkedReportIds||[]).includes(r.id));
    const noteM=entriesMentionedIn(notes,"title",null,...text).filter(n=>!(saved.linkedNoteIds||[]).includes(n.id));
    const allDb=entries.filter(e=>e.id!==saved.id&&!(saved.linkedDbIds||[]).includes(e.id));
    const allRep=(reports||[]).filter(r=>!(saved.linkedReportIds||[]).includes(r.id));
    const allNote=(notes||[]).filter(n=>!(saved.linkedNoteIds||[]).includes(n.id));
    if(els.length+dbM.length+repM.length+noteM.length===0){finalizeSave(saved);return;}
    setPendingSave(saved);
    setSuggestData({elements:els,dbEntries:dbM,reports:repM,notes:noteM,allDb,allRep,allNote});
  };
  const confirmSuggested=sel=>{
    const merged={...pendingSave,
      linkedElements:[...new Set([...(pendingSave.linkedElements||[]),...sel.elements])],
      linkedDbIds:[...new Set([...(pendingSave.linkedDbIds||[]),...sel.db])],
      linkedReportIds:[...new Set([...(pendingSave.linkedReportIds||[]),...sel.reports])],
      linkedNoteIds:[...new Set([...(pendingSave.linkedNoteIds||[]),...sel.notes])],
    };
    finalizeSave(merged);setPendingSave(null);setSuggestData(null);
  };
  const skipSuggested=()=>{finalizeSave(pendingSave);setPendingSave(null);setSuggestData(null);};
  const addManualLinks=sel=>{
    if(!selected)return;
    if(selected.lockedBy&&!isAdmin){setManualLinkOpen(false);return;}
    const patch={
      linkedElements:[...new Set([...(selected.linkedElements||[]),...sel.elements])],
      linkedDbIds:[...new Set([...(selected.linkedDbIds||[]),...sel.db])],
      linkedReportIds:[...new Set([...(selected.linkedReportIds||[]),...sel.reports])],
      linkedNoteIds:[...new Set([...(selected.linkedNoteIds||[]),...sel.notes])],
    };
    updateEntry(selected.id,patch);
    setManualLinkOpen(false);
  };

  const dbLocked=!!selected?.lockedBy;
  const dbCanEdit=!dbLocked||isAdmin;
  // Links tab. Confirmed = stored on this entry, or on the other side pointing here
  // (another entry/report/note's linkedDbIds, or an element's priabora-elem-links).
  // Suggested = live mentions either way (they mention this, or this mentions them)
  // that aren't linked yet or ignored (entry.ignoredLinks).
  let dbLinked=[],dbSuggested=[];
  if(selected){
    const X=selected,xTexts=dbTexts(X,dbFields);
    const out=(k,id)=>(X[k]||[]).includes(id);
    const mentionsX=texts=>entriesMentionedIn([X],"name",null,...texts).length>0;
    const xMentions=(item,key)=>entriesMentionedIn([item],key,null,...xTexts).length>0;
    dbLinked=[
      ...entries.filter(e=>e.id!==X.id&&(out("linkedDbIds",e.id)||(e.linkedDbIds||[]).includes(X.id))).map(linkItem.db),
      ...(reports||[]).filter(r=>out("linkedReportIds",r.id)||(r.linkedDbIds||[]).includes(X.id)).map(linkItem.reports),
      ...(notes||[]).filter(n=>out("linkedNoteIds",n.id)||(n.linkedDbIds||[]).includes(X.id)).map(linkItem.notebook),
      ...ELEMENTS.filter(el=>out("linkedElements",el.n)||(elemLinks[el.n]?.db||[]).includes(X.id)).map(linkItem.table),
    ];
    const skip=new Set([...dbLinked.map(linkKey),...(X.ignoredLinks||[])]);
    dbSuggested=[
      ...entries.filter(e=>e.id!==X.id&&(mentionsX(dbTexts(e,dbFields))||xMentions(e,"name"))).map(linkItem.db),
      ...(reports||[]).filter(r=>mentionsX(reportTexts(r))||xMentions(r,"title")).map(linkItem.reports),
      ...(notes||[]).filter(n=>mentionsX(noteTexts(n))||xMentions(n,"title")).map(linkItem.notebook),
      ...elementsMentionedIn(elemAliases,...xTexts).map(linkItem.table),
    ].filter(i=>!skip.has(linkKey(i)));
  }
  const DB_LINK_FIELD={db:"linkedDbIds",reports:"linkedReportIds",notebook:"linkedNoteIds",table:"linkedElements"};
  const linkFromDb=item=>{const k=DB_LINK_FIELD[item.type];updateEntry(selected.id,{[k]:uniq([...(selected[k]||[]),item.id])});};
  const ignoreFromDb=item=>updateEntry(selected.id,{ignoredLinks:uniq([...(selected.ignoredLinks||[]),linkKey(item)])});
  const dbCol=selected?catColor(getEntryCats(selected)[0],categories):C.blue;
  const DB_TABS=[{id:"entry",label:"Entry"},{id:"links",label:`Links (${dbLinked.length})${dbSuggested.length?` +${dbSuggested.length}`:""}`}];
  const detailContent=selected&&mode==="view"&&(
    <div>
    <div style={{display:"flex",borderBottom:`1px solid ${C.border}`,marginBottom:14}}>
      {DB_TABS.map(t=><button key={t.id} onClick={()=>setDbTab(t.id)} style={{flex:1,background:"none",border:"none",borderBottom:`2px solid ${dbTab===t.id?dbCol:"transparent"}`,color:dbTab===t.id?dbCol:C.muted,padding:"8px 4px",fontFamily:mono,fontSize:10,fontWeight:500,transition:"all 0.12s"}}>{t.label}</button>)}
    </div>
    {dbTab==="links"&&<div className="fade-up"><LinksBrowser linked={dbLinked} suggested={dbSuggested} onNavigate={onNavigate} onLink={linkFromDb} onIgnore={ignoreFromDb} canEdit={dbCanEdit} accent={dbCol} name={selected.name}/></div>}
    {dbTab==="entry"&&<div style={{display:"flex",flexDirection:"column",gap:14}}>
      <div style={{display:"flex",gap:5,flexWrap:"wrap",alignItems:"center"}}>{getEntryCats(selected).map(cid=><Pill key={cid} label={categories.find(c=>c.id===cid)?.label||cid} color={catColor(cid,categories)}/>)}<LockBadge lockedBy={selected.lockedBy}/></div>
      <EditableText value={selected.name} onSave={v=>updateEntry(selected.id,{name:v})} readOnly={!dbCanEdit} placeholder="Entry name…" style={{fontFamily:serif,fontSize:18,color:C.text,fontWeight:700}}/>
      <AkaLine names={selected.aliases}/>
      <div style={{fontFamily:mono,fontSize:9,color:C.faint}}>💡 Select any text below to add a note.</div>
      <div style={{borderLeft:`3px solid ${catColor(getEntryCats(selected)[0],categories)}${STATUS_OPACITY[selected.status||"in-progress"]}`,paddingLeft:12}}>
        <AnnotatableText text={selected.summary} anns={annotations} entryType="db" entryId={selected.id} field="summary" username={username} onAdd={onAddAnnotation} onRemove={onRemoveAnnotation} accent={C.green} placeholder="Summary…" style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.8}}/>
      </div>
      <CompoundPropsGrid fields={entryFields(selected,dbFields,"prop")} properties={selected.properties} readOnly={!dbCanEdit} onSave={(k,v)=>updateEntry(selected.id,{properties:{...(selected.properties||{}),[k]:v}})}/>
      {getEntrySubs(selected).length>0&&<div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{getEntrySubs(selected).map(sid=><Pill key={sid} label={subcategories.find(s=>s.id===sid)?.label||sid} color={C.purple} small/>)}</div>}
      <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{selected.tags.map(t=><Pill key={t} label={t} color={C.muted} small/>)}</div>
      {entryFields(selected,dbFields,"section").map(f=>(
        <div key={f.id}><SLabel accent={f.color}>{f.label}</SLabel>
          <AnnotatableText text={getSectionText(selected,f.id)} anns={annotations} entryType="db" entryId={selected.id} field={f.id} username={username} onAdd={onAddAnnotation} onRemove={onRemoveAnnotation} accent={f.color} placeholder={`Click to add ${f.label.toLowerCase()}…`} style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.8,borderLeft:`3px solid ${f.color}44`,paddingLeft:12}}/>
        </div>
      ))}
      <ElementMentionPills elements={elementsMentionedIn(elemAliases,selected.name,(selected.aliases||[]).join(" \n "),selected.summary,...visibleSectionTexts(selected,dbFields),(selected.tags||[]).join(" "))} onNavigate={onNavigate}/>
      <LinkedEntriesDisplay entry={selected} dbEntries={entries} reports={reports} notes={notes} onNavigate={onNavigate}/>
      {selected.links?.filter(l=>l.url).length>0&&<div style={{display:"flex",flexDirection:"column",gap:6}}>{selected.links.filter(l=>l.url).map(l=><a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" style={{fontFamily:mono,fontSize:11,color:C.blue,textDecoration:"none",borderBottom:`1px dashed ${C.blue}55`,width:"fit-content"}}>🔗 {l.label||l.url}</a>)}</div>}
      {selected.photos?.length>0&&<div style={{display:"flex",flexWrap:"wrap",gap:8}}>{selected.photos.map(p=><img key={p.id} src={p.url||p.dataUrl} alt={p.caption||""} title={p.caption||""} onClick={()=>openPhoto(p)} style={{width:74,height:74,objectFit:"cover",borderRadius:6,border:`1px solid ${C.border}`,cursor:"zoom-in"}}/>)}</div>}
      <p style={{fontFamily:mono,fontSize:10,color:C.faint}}>Added {selected.date}{selected.createdBy?` · by ${selected.createdBy}`:""}</p>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        {dbCanEdit&&<Btn onClick={startEdit} accent={C.blue} small>Edit</Btn>}
        {dbCanEdit&&<Btn onClick={()=>setManualLinkOpen(true)} accent={C.orange} small outlined>+ Add link</Btn>}
        {dbCanEdit&&<Btn onClick={()=>del(selected.id)} accent="#f87171" small outlined>Delete</Btn>}
        {isAdmin&&<LockToggleBtn locked={dbLocked} onToggle={toggleLock}/>}
      </div>
    </div>}
    </div>
  );

  const editContent=draft&&(mode==="new"||mode==="edit")&&(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>
      <Input value={draft.name} onChange={e=>setDraft(d=>({...d,name:e.target.value}))} placeholder="Entry name…" style={{fontFamily:serif,fontSize:14}}/>
      <Input value={draft.aliasesStr||""} onChange={e=>setDraft(d=>({...d,aliasesStr:e.target.value}))} placeholder="Also known as (comma-separated)… e.g. caustic soda, lye"/>
      {dupes.length>0&&<div style={{fontFamily:mono,fontSize:10,color:C.yellow,background:C.yellow+"12",border:`1px solid ${C.yellow}33`,borderRadius:5,padding:"7px 10px",lineHeight:1.6}}>⚠ Already in the DB as {dupes.map(e=>`“${e.name}”`).join(", ")}. You can still save if this is something different.</div>}
      <Textarea value={draft.summary} onChange={e=>setDraft(d=>({...d,summary:e.target.value}))} placeholder="Summary…" rows={4}/>
      <Input value={draft.tagsStr} onChange={e=>setDraft(d=>({...d,tagsStr:e.target.value}))} placeholder="Tags (comma-separated)…"/>
      <div><SLabel accent={C.blue}>Status</SLabel><StatusPicker status={draft.status} onChange={s=>setDraft(d=>({...d,status:s}))}/></div>
      <div><SLabel accent={C.blue}>Categories</SLabel><ChipPicker options={categories} selected={draft.categories} onToggle={toggleCat} onAddNew={addNewCategoryToDraft} color={C.blue}/></div>
      <div><SLabel accent={C.purple}>Subcategories</SLabel><ChipPicker options={subcategories} selected={draft.subcategories} onToggle={toggleSub} onAddNew={addNewSubcategoryToDraft} color={C.purple}/></div>
      <div><SLabel accent={C.blue}>Fields</SLabel><FieldPicker defs={dbFields} setDefs={setDbFields} ids={entryFieldIds(draft,dbFields)} following={draft.fields==="standard"} onChange={fields=>setDraft(d=>({...d,fields}))} onUseStandard={()=>setDraft(d=>({...d,fields:"standard"}))} groups={DB_FIELD_GROUPS}/></div>
      {entryFields(draft,dbFields,"prop").length>0&&<div><SLabel accent={C.blue}>Properties</SLabel><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>{entryFields(draft,dbFields,"prop").map(({id:key,label})=>(
        <Input key={key} value={draft.properties?.[key]||""} onChange={e=>setDraft(d=>({...d,properties:{...d.properties,[key]:e.target.value}}))} placeholder={label}/>
      ))}</div></div>}
      <div><SLabel accent={C.teal}>Links</SLabel><LinkListEditor links={draft.links} onChange={links=>setDraft(d=>({...d,links}))}/></div>
      <div><SLabel accent={C.green}>Photos</SLabel><PhotoPicker photos={draft.photos} onChange={photos=>setDraft(d=>({...d,photos}))} entryId={draft.id}/></div>
      {entryFields(draft,dbFields,"section").map(f=>(
        <div key={f.id}><SLabel accent={f.color}>{f.label}</SLabel><Textarea value={getSectionText(draft,f.id)} onChange={e=>{const v=e.target.value;setDraft(d=>({...d,...sectionPatch(d,f.id,v)}));}} placeholder={f.placeholder||`${f.label}…`} rows={4}/></div>
      ))}
      <div style={{display:"flex",gap:8,paddingBottom:12}}><Btn onClick={saveEntry} accent={C.green}>Save entry</Btn><Btn onClick={cancelEdit} accent={C.muted} outlined>Cancel</Btn></div>
    </div>
  );

  return (
    <div style={{display:"flex",gap:16,height:"100%",minHeight:0}}>
      {suggestData&&<LinkSuggestModal elements={suggestData.elements} dbEntries={suggestData.dbEntries} reports={suggestData.reports} notes={suggestData.notes} allDbEntries={suggestData.allDb} allReports={suggestData.allRep} allNotes={suggestData.allNote} excludeElements={pendingSave?.linkedElements||[]} onConfirm={confirmSuggested} onSkip={skipSuggested}/>}
      {manualLinkOpen&&selected&&<LinkSuggestModal mode="manage" allDbEntries={entries.filter(e=>e.id!==selected.id&&!(selected.linkedDbIds||[]).includes(e.id))} allReports={(reports||[]).filter(r=>!(selected.linkedReportIds||[]).includes(r.id))} allNotes={(notes||[]).filter(n=>!(selected.linkedNoteIds||[]).includes(n.id))} excludeElements={selected.linkedElements||[]} onConfirm={addManualLinks} onSkip={()=>setManualLinkOpen(false)}/>}
      <div style={{flex:1,minWidth:0,display:"flex",flexDirection:"column",gap:12,overflowY:"auto"}}>
        <Btn onClick={startNew} accent={C.green} small>+ New entry</Btn>
        {/* Search + filter */}
        <div style={{display:"flex",flexDirection:"column",gap:8}}>
          <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search entries…"/>
          <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}>
            <button onClick={()=>setFilterCat("All")} style={{background:filterCat==="All"?C.blue+"20":C.surface,border:`1px solid ${filterCat==="All"?C.blue+"55":C.border}`,borderRadius:5,color:filterCat==="All"?C.blue:C.muted,padding:"6px 10px",fontFamily:mono,fontSize:10,fontWeight:500,transition:"all 0.12s"}}>All</button>
            {categories.map(cat=><button key={cat.id} onClick={()=>setFilterCat(cat.id)} style={{background:filterCat===cat.id?cat.color+"20":C.surface,border:`1px solid ${filterCat===cat.id?cat.color+"55":C.border}`,borderRadius:5,color:filterCat===cat.id?cat.color:C.muted,padding:"6px 10px",fontFamily:mono,fontSize:10,fontWeight:500,transition:"all 0.12s"}}>{cat.label}</button>)}
            {!addingCat?<button onClick={()=>setAddingCat(true)} style={{background:"none",border:`1px dashed ${C.border}`,borderRadius:5,color:C.muted,padding:"6px 10px",fontFamily:mono,fontSize:10}}>+ New category</button>:
            <span style={{display:"flex",gap:4}}>
              <input autoFocus value={newCatDraft} onChange={e=>setNewCatDraft(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addCategory();}if(e.key==="Escape"){setAddingCat(false);setNewCatDraft("");}}} placeholder="Category name…"
                style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:5,padding:"6px 8px",color:C.text,fontFamily:mono,fontSize:10,width:120}}/>
              <button onClick={addCategory} style={{background:C.blue+"20",border:`1px solid ${C.blue}55`,borderRadius:5,color:C.blue,padding:"6px 10px",fontFamily:mono,fontSize:10}}>Add</button>
            </span>}
          </div>
        </div>
        {/* Entry list */}
        {filtered.length===0?<div style={{textAlign:"center",padding:"40px 20px",color:C.faint,fontFamily:mono,fontSize:12}}>No entries yet — tap + New entry to add one.</div>
        :filtered.map(e=>{const cats=getEntryCats(e);const col=catColor(cats[0],categories);const isSel=selected?.id===e.id&&showDetail;const stat=e.status||"in-progress";const bgA=STATUS_BG_ALPHA[stat],hovA=STATUS_HOVER_ALPHA[stat];return(
          <div key={e.id} onClick={()=>openEntry(e)} style={{background:isSel?col+"2a":col+bgA,...statusBorderStyle(stat,col),boxShadow:isSel?`0 0 0 1px ${col}55`:"none",borderRadius:7,padding:"12px 14px",marginBottom:6,cursor:"pointer",transition:"all 0.12s"}}
            onMouseEnter={e2=>{if(!isSel)e2.currentTarget.style.background=col+hovA;}} onMouseLeave={e2=>{if(!isSel)e2.currentTarget.style.background=col+bgA;}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:5,gap:8}}>
              <span style={{fontFamily:serif,fontSize:14,color:C.text,fontWeight:600,flex:1,minWidth:0}}>{e.name}</span>
              <div style={{display:"flex",gap:4,flexWrap:"wrap",justifyContent:"flex-end",flexShrink:0}}>
                {cats.length>0&&<Pill label={categories.find(c=>c.id===cats[0])?.label||cats[0]} color={col} small/>}
                {cats.length>1&&<Pill label={`+${cats.length-1}`} color={C.muted} small/>}
                <LockBadge lockedBy={e.lockedBy} small/>
              </div>
            </div>
            {otherNameHit(e)&&<div style={{fontFamily:mono,fontSize:10,color:C.faint,fontStyle:"italic",marginTop:-2,marginBottom:5}}>matched “{otherNameHit(e)}”</div>}
            <p style={{fontFamily:mono,fontSize:11,color:C.muted,lineHeight:1.6,marginBottom:7,display:"-webkit-box",WebkitLineClamp:2,WebkitBoxOrient:"vertical",overflow:"hidden"}}>{e.summary}</p>
            <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{e.tags.map(t=><Pill key={t} label={t} color={C.faint} small/>)}{e.photos?.length>0&&<Pill label={`📷 ${e.photos.length}`} color={C.faint} small/>}{e.links?.filter(l=>l.url).length>0&&<Pill label={`🔗 ${e.links.filter(l=>l.url).length}`} color={C.faint} small/>}</div>
          </div>
        );})}
      </div>

      {/* Desktop right panel */}
      {!isMobile&&showDetail&&(
        <div style={{width:340,flexShrink:0,overflowY:"auto"}}>
          <Card style={{padding:18}}>
            <div style={{display:"flex",justifyContent:"flex-end",marginBottom:8}}><button onClick={()=>setShowDetail(false)} style={{background:"none",border:"none",color:C.muted,fontSize:16}}>✕</button></div>
            {mode==="view"?detailContent:editContent}
          </Card>
        </div>
      )}
      {/* Mobile sheet */}
      {isMobile&&<Sheet open={showDetail} onClose={()=>setShowDetail(false)} title={mode==="new"?"New Entry":mode==="edit"?"Edit Entry":selected?.name||""}>{mode==="view"?detailContent:editContent}</Sheet>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// SPECTRUM MODULE
// ═══════════════════════════════════════════════════════════════════════════════
function SpectrumModule({onSaveToDb,setSpectraResults,dbEntries,reports,setReports}) {
  const [file,setFile]=useState(null);const [preview,setPreview]=useState(null);const [specType,setSpecType]=useState("auto");
  const [loading,setLoading]=useState(false);const [result,setResult]=useState(null);const [error,setError]=useState(null);
  const [dragOver,setDragOver]=useState(false);const [savedDb,setSavedDb]=useState(false);
  const [showLink,setShowLink]=useState(false);const [pendingSave,setPendingSave]=useState(null);
  const inputRef=useRef();
  const handleFile=useCallback(f=>{setFile(f);setResult(null);setError(null);setSavedDb(false);if(fileKind(f)==="image")setPreview(URL.createObjectURL(f));else setPreview(null);},[]);
  const analyse=async()=>{
    if(!file)return;setLoading(true);setResult(null);setError(null);setSavedDb(false);
    const det=specType==="auto"?"NMR or IR (auto-detect)":specType.toUpperCase();
    const sys=`You are an expert analytical chemistry assistant. Analyse and respond ONLY with valid JSON (no markdown):{"spectrumType":"NMR"|"IR"|"NMR+IR","peaks":[{"position":"string","intensity":"strong|medium|weak","assignment":"string","group":"string","groupColor":"#hex"}],"functionalGroups":[{"name":"string","evidence":"string","confidence":"High|Medium|Low"}],"structureGuess":{"name":"string","formula":"string","confidence":"High|Medium|Low","reasoning":"string","alternatives":["string"]},"examNotes":["string"],"summary":"string"}`;
    try{let messages;const fk=fileKind(file);
      if(fk==="image"){const b64=await toBase64(file);messages=[{role:"user",content:[{type:"image",source:{type:"base64",media_type:imgMime(file),data:b64}},{type:"text",text:`Analyse this ${det} spectrum.`}]}];}
      else if(fk==="pdf"){const b64=await toBase64(file);messages=[{role:"user",content:[{type:"document",source:{type:"base64",media_type:"application/pdf",data:b64}},{type:"text",text:`Analyse ${det} spectrum.`}]}];}
      else if(fk==="csv"){const t=await toText(file);messages=[{role:"user",content:`${det} data:\n\n${t.slice(0,7000)}\n\nAnalyse.`}];}
      else if(fk==="xlsx"){const buf=await file.arrayBuffer();const XLSX=await import("https://cdn.sheetjs.com/xlsx-0.20.1/package/xlsx.mjs");const wb=XLSX.read(buf,{type:"array"});const csv=XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]);messages=[{role:"user",content:`${det} data:\n\n${csv.slice(0,7000)}\n\nAnalyse.`}];}
      else throw new Error("Unsupported file type.");
      const t=await callClaude(sys,messages);setResult(parseJSON(t));
    }catch(e){setError(e.message||"Analysis failed.");}setLoading(false);
  };
  const saveToDb=()=>{if(!result)return;onSaveToDb({id:Date.now(),name:result.structureGuess?.name||`Spectrum ${new Date().toLocaleDateString()}`,category:"Compound",summary:result.summary||"",tags:(result.functionalGroups||[]).slice(0,4).map(g=>g.name.toLowerCase()),date:new Date().toISOString().split("T")[0]});setSavedDb(true);};
  const attachToReport=()=>{if(!result)return;setPendingSave({id:Date.now(),name:result.structureGuess?.name||`Spectrum ${new Date().toLocaleDateString()}`,spectrumType:result.spectrumType,summary:result.summary,date:new Date().toISOString().split("T")[0],resultData:result});setShowLink(true);};
  const confirmLinks=(selS,selD)=>{const meta={...pendingSave};setSpectraResults(p=>[meta,...p]);if(selS.length>0)setReports(prev=>prev.map(r=>selS.includes(r.id)?{...r,linkedSpectra:[...r.linkedSpectra,meta.id]}:r));setShowLink(false);setPendingSave(null);};
  const accent=result?.spectrumType?.includes("IR")?C.green:C.blue;
  return (
    <div style={{display:"flex",flexDirection:"column",gap:14,overflowY:"auto",height:"100%"}}>
      {showLink&&<LinkPickerModal title="Link spectrum to reports" dbEntries={dbEntries} spectraResults={reports} currentLinkedSpectra={[]} currentLinkedDbIds={[]} onConfirm={confirmLinks} onClose={()=>setShowLink(false)}/>}
      <div onDrop={e=>{e.preventDefault();setDragOver(false);const f=e.dataTransfer.files[0];if(f)handleFile(f);}} onDragOver={e=>{e.preventDefault();setDragOver(true);}} onDragLeave={()=>setDragOver(false)} onClick={()=>!file&&inputRef.current.click()}
        style={{border:`2px dashed ${dragOver?C.blue:file?C.blue+"40":C.border}`,borderRadius:10,padding:24,background:dragOver?C.blue+"08":file?C.panel:C.surface,cursor:file?"default":"pointer",transition:"all 0.18s",display:"flex",flexDirection:"column",alignItems:"center",gap:10}}>
        <input ref={inputRef} type="file" accept="image/*,.pdf,.xlsx,.xls,.csv" style={{display:"none"}} onChange={e=>e.target.files[0]&&handleFile(e.target.files[0])}/>
        {!file?(<><div style={{fontSize:30,opacity:0.35}}>⚗️</div><div style={{fontFamily:serif,fontSize:14,color:C.muted}}>Tap to upload spectrum</div><div style={{fontFamily:mono,fontSize:10,color:C.faint}}>Image · PDF · Excel · CSV</div></>):(
          <div style={{width:"100%",display:"flex",alignItems:"center",gap:14,flexWrap:"wrap"}}>
            {preview&&<img src={preview} alt="spectrum" style={{maxHeight:120,maxWidth:180,borderRadius:5,border:`1px solid ${C.border}`,objectFit:"contain",background:"#fff"}}/>}
            <div style={{flex:1}}><div style={{fontFamily:serif,fontSize:13,color:C.text,marginBottom:3}}>{file.name}</div><div style={{fontFamily:mono,fontSize:10,color:C.muted,marginBottom:8}}>{(file.size/1024).toFixed(1)} KB</div><Btn onClick={e=>{e.stopPropagation();setFile(null);setPreview(null);setResult(null);setError(null);}} accent={C.muted} small outlined>Remove</Btn></div>
          </div>
        )}
      </div>
      <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}>
        {[["auto","Auto"],["nmr","NMR"],["ir","IR"],["both","NMR+IR"]].map(([v,l])=><button key={v} onClick={()=>setSpecType(v)} style={{background:specType===v?C.blue+"20":C.surface,border:`1px solid ${specType===v?C.blue+"55":C.border}`,borderRadius:5,color:specType===v?C.blue:C.muted,padding:"7px 10px",fontFamily:mono,fontSize:10,fontWeight:500,transition:"all 0.12s"}}>{l}</button>)}
        <Btn onClick={analyse} disabled={!file||loading} accent={C.blue} small style={{marginLeft:"auto"}}>{loading?<span style={{display:"flex",alignItems:"center",gap:6}}><span style={{animation:"pulse 1s infinite",display:"inline-block"}}>◉</span>…</span>:"Analyse →"}</Btn>
      </div>
      {result&&<div style={{display:"flex",gap:8,flexWrap:"wrap"}}><Btn onClick={saveToDb} accent={savedDb?C.green:C.purple} small disabled={savedDb}>{savedDb?"✓ Saved to DB":"Save to DB"}</Btn><Btn onClick={attachToReport} accent={C.teal} small>⇢ Attach to report</Btn></div>}
      {error&&<div style={{background:"#f8717115",border:"1px solid #f8717130",borderRadius:7,padding:"12px 14px",fontFamily:mono,fontSize:11,color:"#f87171"}}>⚠ {error}</div>}
      {result&&(
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <Card style={{padding:"12px 16px",display:"flex",alignItems:"center",gap:10}}><div style={{width:8,height:8,borderRadius:"50%",background:accent,boxShadow:`0 0 10px ${accent}88`}}/><span style={{fontFamily:serif,fontSize:15,color:C.text,fontWeight:600}}>{result.spectrumType} Analysis</span>{result.structureGuess?.name&&<span style={{fontFamily:mono,fontSize:11,color:C.muted}}>· {result.structureGuess.name}</span>}</Card>
          {result.summary&&<p style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.8}}>{result.summary}</p>}
          {result.structureGuess&&<Card style={{padding:14}}><SLabel accent={C.green}>Likely Compound</SLabel><div style={{fontFamily:serif,fontSize:16,color:C.text,fontWeight:700,marginBottom:4}}>{result.structureGuess.name}</div>{result.structureGuess.formula&&<div style={{fontFamily:mono,fontSize:12,color:C.green,marginBottom:8}}>{result.structureGuess.formula}</div>}{result.structureGuess.reasoning&&<p style={{fontFamily:mono,fontSize:11,color:C.muted,lineHeight:1.7}}>{result.structureGuess.reasoning}</p>}</Card>}
          {result.functionalGroups?.length>0&&<Card style={{padding:14}}><SLabel accent={C.pink}>Functional Groups</SLabel><div style={{display:"flex",flexWrap:"wrap",gap:7}}>{result.functionalGroups.map((g,i)=>{const cols=[C.green,C.blue,C.pink,C.yellow,C.orange,C.purple];const c=cols[i%cols.length];return<div key={i} style={{background:c+"12",border:`1px solid ${c}25`,borderRadius:7,padding:"9px 11px",flex:"1 1 130px"}}><div style={{fontFamily:serif,fontSize:13,color:c,marginBottom:3}}>{g.name}</div><div style={{fontFamily:mono,fontSize:10,color:C.muted,lineHeight:1.5,marginBottom:4}}>{g.evidence}</div><Pill label={g.confidence} small color={g.confidence==="High"?C.green:g.confidence==="Medium"?C.yellow:C.orange}/></div>;})}</div></Card>}
          {result.peaks?.length>0&&<Card style={{padding:14}}><SLabel accent={accent}>Peak Assignments</SLabel><div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontFamily:mono,fontSize:11}}><thead><tr style={{borderBottom:`1px solid ${C.border}`}}>{["Position","Intensity","Assignment","Group"].map(h=><th key={h} style={{textAlign:"left",padding:"6px 8px",color:C.faint,fontSize:9,textTransform:"uppercase",letterSpacing:"0.06em",fontWeight:500}}>{h}</th>)}</tr></thead><tbody>{result.peaks.map((p,i)=><tr key={i} className="hover-row" style={{borderBottom:`1px solid ${C.border}40`}}><td style={{padding:"7px 8px",color:C.text,fontWeight:600}}>{p.position}</td><td style={{padding:"7px 8px",color:C.muted}}>{p.intensity||"—"}</td><td style={{padding:"7px 8px",color:C.muted}}>{p.assignment}</td><td style={{padding:"7px 8px"}}>{p.group&&<Pill label={p.group} color={p.groupColor||C.blue} small/>}</td></tr>)}</tbody></table></div></Card>}
          {result.examNotes?.length>0&&<Card style={{padding:14}}><SLabel accent={C.yellow}>Exam Notes</SLabel><div style={{display:"flex",flexDirection:"column",gap:6}}>{result.examNotes.map((n,i)=><div key={i} style={{background:C.surface,border:`1px solid ${C.border}`,borderLeft:`3px solid ${C.yellow}`,borderRadius:5,padding:"8px 11px",fontFamily:mono,fontSize:11,color:C.muted,lineHeight:1.7}}><span style={{color:C.yellow,marginRight:8}}>▸</span>{n}</div>)}</div></Card>}
        </div>
      )}
      {!file&&!result&&<div style={{textAlign:"center",padding:"30px 20px",color:C.faint,fontFamily:mono,fontSize:11,lineHeight:2}}>Upload a spectrum to begin analysis.</div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// NOTEBOOK MODULE
// ═══════════════════════════════════════════════════════════════════════════════
function NotebookModule({notes,setNotes,openId,onOpened,onNavigate,dbEntries,reports,username,isAdmin,annotations,onAddAnnotation,onRemoveAnnotation}) {
  const {aliases:elemAliases}=useContext(ElementsContext);
  const [categories,setCategories]=useLS("priabora-categories",DEFAULT_CATEGORIES);
  const [sel,setSel]=useState(null);const [editing,setEditing]=useState(false);const [creating,setCreating]=useState(false);
  const [draft,setDraft]=useState({title:"",content:"",tags:"",status:"in-progress",categories:[]});const [aiLoading,setAiLoading]=useState(false);
  const toggleCat=id=>setDraft(d=>({...d,categories:(d.categories||[]).includes(id)?d.categories.filter(x=>x!==id):[...(d.categories||[]),id]}));
  const addNewCategoryToDraft=label=>{if(!categories.some(c=>c.id===label)){const color=CAT_PALETTE[categories.length%CAT_PALETTE.length];setCategories(p=>[...p,{id:label,label,color}]);}setDraft(d=>(d.categories||[]).includes(label)?d:{...d,categories:[...(d.categories||[]),label]});};
  const [search,setSearch]=useState("");const [filterCat,setFilterCat]=useState("All");
  const [addingCat,setAddingCat]=useState(false);const [newCatDraft,setNewCatDraft]=useState("");
  const addCategory=()=>{const label=newCatDraft.trim();if(!label){setAddingCat(false);return;}if(!categories.some(c=>c.id===label)){const color=CAT_PALETTE[categories.length%CAT_PALETTE.length];setCategories(p=>[...p,{id:label,label,color}]);}setAddingCat(false);setNewCatDraft("");};
  const toggleLock=()=>{
    if(!isAdmin||!sel)return;
    const willLock=!sel.lockedBy;
    const u={...sel,lockedBy:willLock?username:null};
    setNotes(p=>p.map(n=>n.id===sel.id?u:n));setSel(u);
    logActivity("notebook",willLock?"locked":"unlocked",sel.title,username);
  };
  const [showDetail,setShowDetail]=useState(false);
  const [pendingSave,setPendingSave]=useState(null);
  const [pendingKind,setPendingKind]=useState(null);
  const [suggestData,setSuggestData]=useState(null);
  const [manualLinkOpen,setManualLinkOpen]=useState(false);
  const isMobile=useIsMobile();
  const openNote=n=>{setSel(n);setEditing(false);setShowDetail(true);};
  useEffect(()=>{
    if(openId==null)return;
    const n=notes.find(x=>x.id===openId);
    if(n)openNote(n);
    onOpened&&onOpened();
  },[openId]);
  const startNew=()=>{setDraft({title:"",content:"",tags:"",status:"in-progress",categories:[]});setCreating(true);setSel(null);setShowDetail(true);};
  const finalizeSave=(n,kind)=>{
    if(kind==="new"){setNotes(p=>[n,...p]);setSel(n);setCreating(false);logActivity("notebook","added",n.title,username);}
    else{setNotes(p=>p.map(x=>x.id===n.id?n:x));setSel(n);setEditing(false);logActivity("notebook","edited",n.title,username);}
  };
  const stageSave=(n,kind)=>{
    const text=[n.title,n.content,(n.tags||[]).join(" ")];
    const els=elementsMentionedIn(elemAliases,...text).filter(el=>!(n.linkedElements||[]).includes(el.n));
    const dbM=entriesMentionedIn(dbEntries,"name",null,...text).filter(e=>!(n.linkedDbIds||[]).includes(e.id));
    const repM=entriesMentionedIn(reports,"title",null,...text).filter(r=>!(n.linkedReportIds||[]).includes(r.id));
    const noteM=entriesMentionedIn(notes,"title",n.id,...text).filter(x=>!(n.linkedNoteIds||[]).includes(x.id));
    const allDb=(dbEntries||[]).filter(e=>!(n.linkedDbIds||[]).includes(e.id));
    const allRep=(reports||[]).filter(r=>!(n.linkedReportIds||[]).includes(r.id));
    const allNote=notes.filter(x=>x.id!==n.id&&!(n.linkedNoteIds||[]).includes(x.id));
    if(els.length+dbM.length+repM.length+noteM.length===0){finalizeSave(n,kind);return;}
    setPendingSave(n);setPendingKind(kind);
    setSuggestData({elements:els,dbEntries:dbM,reports:repM,notes:noteM,allDb,allRep,allNote});
  };
  const saveNew=()=>{if(!draft.title.trim())return;const n={id:Date.now(),title:draft.title,date:new Date().toISOString().split("T")[0],tags:draft.tags.split(",").map(t=>t.trim()).filter(Boolean),content:draft.content,aiSummary:null,createdBy:username||"",lockedBy:null,status:draft.status||"in-progress",categories:draft.categories||[]};stageSave(n,"new");};
  const saveEdit=()=>{const u={...sel,title:draft.title,content:draft.content,tags:draft.tags.split(",").map(t=>t.trim()).filter(Boolean),status:draft.status||"in-progress",categories:draft.categories||[]};stageSave(u,"edit");};
  const confirmSuggested=sel2=>{
    const merged={...pendingSave,
      linkedElements:[...new Set([...(pendingSave.linkedElements||[]),...sel2.elements])],
      linkedDbIds:[...new Set([...(pendingSave.linkedDbIds||[]),...sel2.db])],
      linkedReportIds:[...new Set([...(pendingSave.linkedReportIds||[]),...sel2.reports])],
      linkedNoteIds:[...new Set([...(pendingSave.linkedNoteIds||[]),...sel2.notes])],
    };
    finalizeSave(merged,pendingKind);
    setPendingSave(null);setSuggestData(null);setPendingKind(null);
  };
  const skipSuggested=()=>{finalizeSave(pendingSave,pendingKind);setPendingSave(null);setSuggestData(null);setPendingKind(null);};
  const addManualLinks=sel2=>{
    if(!sel)return;
    if(sel.lockedBy&&!isAdmin){setManualLinkOpen(false);return;}
    const u={...sel,
      linkedElements:[...new Set([...(sel.linkedElements||[]),...sel2.elements])],
      linkedDbIds:[...new Set([...(sel.linkedDbIds||[]),...sel2.db])],
      linkedReportIds:[...new Set([...(sel.linkedReportIds||[]),...sel2.reports])],
      linkedNoteIds:[...new Set([...(sel.linkedNoteIds||[]),...sel2.notes])],
    };
    setNotes(p=>p.map(n=>n.id===sel.id?u:n));setSel(u);setManualLinkOpen(false);
  };
  const startEdit=()=>{setDraft({title:sel.title,content:sel.content,tags:sel.tags.join(", "),status:sel.status||"in-progress",categories:getEntryCats(sel)});setEditing(true);};
  const del=id=>{
    const n=notes.find(x=>x.id===id);
    if(n?.lockedBy&&!isAdmin)return;
    setNotes(p=>p.filter(x=>x.id!==id));setSel(null);setShowDetail(false);
    if(n) logActivity("notebook","deleted",n.title,username);
  };
  const aiSummarise=async()=>{if(!sel)return;setAiLoading(true);try{const t=await callClaude("You are a chemistry tutor. Summarise this lab note (3-4 sentences), highlight key chemistry, and suggest one follow-up question.",[{role:"user",content:`Title: ${sel.title}\n\n${sel.content}`}]);const u={...sel,aiSummary:t};setNotes(p=>p.map(n=>n.id===sel.id?u:n));setSel(u);}catch{}setAiLoading(false);};
  const filtered=notes.filter(n=>{const mc=filterCat==="All"||getEntryCats(n).includes(filterCat);const q=search.toLowerCase();return mc&&(!q||n.title.toLowerCase().includes(q)||(n.content||"").toLowerCase().includes(q)||(n.tags||[]).some(t=>t.includes(q)));});

  const detailContent=(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>
      {creating&&<>
        <Input value={draft.title} onChange={e=>setDraft(d=>({...d,title:e.target.value}))} placeholder="Title…" style={{fontFamily:serif,fontSize:14}}/>
        <Input value={draft.tags} onChange={e=>setDraft(d=>({...d,tags:e.target.value}))} placeholder="Tags (comma-separated)…"/>
        <div><SLabel accent={C.purple}>Status</SLabel><StatusPicker status={draft.status} onChange={s=>setDraft(d=>({...d,status:s}))}/></div>
        <div><SLabel accent={C.blue}>Categories</SLabel><ChipPicker options={categories} selected={draft.categories||[]} onToggle={toggleCat} onAddNew={addNewCategoryToDraft} color={C.blue}/></div>
        <Textarea value={draft.content} onChange={e=>setDraft(d=>({...d,content:e.target.value}))} placeholder="Write your lab notes here…" rows={10}/>
        <div style={{display:"flex",gap:8}}><Btn onClick={saveNew} accent={C.green}>Save</Btn><Btn onClick={()=>{setCreating(false);setShowDetail(false);}} accent={C.muted} outlined>Cancel</Btn></div>
      </>}
      {sel&&!creating&&!editing&&(()=>{const noteLocked=!!sel.lockedBy;const noteCanEdit=!noteLocked||isAdmin;return<>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:8}}>
          <div><div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginBottom:3}}><span style={{fontFamily:serif,fontSize:18,color:C.text,fontWeight:700}}>{sel.title}</span>{getEntryCats(sel).map(cid=><Pill key={cid} label={categories.find(c=>c.id===cid)?.label||cid} color={catColor(cid,categories)}/>)}<StatusPill status={sel.status||"in-progress"}/><LockBadge lockedBy={sel.lockedBy}/></div><div style={{fontFamily:mono,fontSize:10,color:C.muted}}>{sel.date}{sel.createdBy?` · by ${sel.createdBy}`:""}</div></div>
          <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
            {noteCanEdit&&<Btn onClick={startEdit} accent={C.blue} small>Edit</Btn>}
            {noteCanEdit&&<Btn onClick={()=>setManualLinkOpen(true)} accent={C.orange} small outlined>+ Add link</Btn>}
            {noteCanEdit&&<Btn onClick={()=>del(sel.id)} accent="#f87171" small outlined>Delete</Btn>}
            {isAdmin&&<LockToggleBtn locked={noteLocked} onToggle={toggleLock}/>}
          </div>
        </div>
        {sel.tags?.length>0&&<div style={{display:"flex",gap:5,flexWrap:"wrap"}}>{sel.tags.map(t=><Pill key={t} label={t} color={C.purple} small/>)}</div>}
        <div style={{fontFamily:mono,fontSize:9,color:C.faint}}>💡 Select any text below to add a note.</div>
        <AnnotatableText tag="div" text={sel.content} anns={annotations} entryType="notebook" entryId={sel.id} field="content" username={username} onAdd={onAddAnnotation} onRemove={onRemoveAnnotation} accent={C.purple} style={{fontFamily:mono,fontSize:15,color:C.muted,lineHeight:1.9,whiteSpace:"pre-wrap",borderLeft:`3px solid ${C.border}`,paddingLeft:12}}/>
        <ElementMentionPills elements={elementsMentionedIn(elemAliases,sel.title,sel.content,(sel.tags||[]).join(" "))} onNavigate={onNavigate}/>
        <LinkedEntriesDisplay entry={sel} dbEntries={dbEntries} reports={reports} notes={notes} onNavigate={onNavigate}/>
        {sel.aiSummary?<Card style={{padding:14,border:`1px solid ${C.purple}33`,borderLeft:`3px solid ${C.purple}`}}><SLabel accent={C.purple}>AI Summary</SLabel><p style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.8}}>{sel.aiSummary}</p></Card>:<Btn onClick={aiSummarise} disabled={aiLoading} accent={C.purple} small full>{aiLoading?"Summarising…":"✦ Get AI tutor summary"}</Btn>}
      </>;})()}
      {sel&&editing&&<>
        <Input value={draft.title} onChange={e=>setDraft(d=>({...d,title:e.target.value}))} placeholder="Title…" style={{fontFamily:serif,fontSize:14}}/>
        <Input value={draft.tags} onChange={e=>setDraft(d=>({...d,tags:e.target.value}))} placeholder="Tags…"/>
        <div><SLabel accent={C.purple}>Status</SLabel><StatusPicker status={draft.status} onChange={s=>setDraft(d=>({...d,status:s}))}/></div>
        <div><SLabel accent={C.blue}>Categories</SLabel><ChipPicker options={categories} selected={draft.categories||[]} onToggle={toggleCat} onAddNew={addNewCategoryToDraft} color={C.blue}/></div>
        <Textarea value={draft.content} onChange={e=>setDraft(d=>({...d,content:e.target.value}))} rows={10}/>
        <div style={{display:"flex",gap:8}}><Btn onClick={saveEdit} accent={C.green}>Save</Btn><Btn onClick={()=>setEditing(false)} accent={C.muted} outlined>Cancel</Btn></div>
      </>}
    </div>
  );

  return (
    <div style={{height:"100%",overflow:"hidden",display:"flex",flexDirection:"column",gap:12}}>
      {suggestData&&<LinkSuggestModal elements={suggestData.elements} dbEntries={suggestData.dbEntries} reports={suggestData.reports} notes={suggestData.notes} allDbEntries={suggestData.allDb} allReports={suggestData.allRep} allNotes={suggestData.allNote} excludeElements={pendingSave?.linkedElements||[]} onConfirm={confirmSuggested} onSkip={skipSuggested}/>}
      {manualLinkOpen&&sel&&<LinkSuggestModal mode="manage" allDbEntries={(dbEntries||[]).filter(e=>!(sel.linkedDbIds||[]).includes(e.id))} allReports={(reports||[]).filter(r=>!(sel.linkedReportIds||[]).includes(r.id))} allNotes={notes.filter(n=>n.id!==sel.id&&!(sel.linkedNoteIds||[]).includes(n.id))} excludeElements={sel.linkedElements||[]} onConfirm={addManualLinks} onSkip={()=>setManualLinkOpen(false)}/>}
      <Btn onClick={startNew} accent={C.green} small>+ New entry</Btn>
      <div style={{display:"flex",flexDirection:"column",gap:8}}>
        <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search entries…"/>
        <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}>
          <button onClick={()=>setFilterCat("All")} style={{background:filterCat==="All"?C.blue+"20":C.surface,border:`1px solid ${filterCat==="All"?C.blue+"55":C.border}`,borderRadius:5,color:filterCat==="All"?C.blue:C.muted,padding:"6px 10px",fontFamily:mono,fontSize:10,fontWeight:500,transition:"all 0.12s"}}>All</button>
          {categories.map(cat=><button key={cat.id} onClick={()=>setFilterCat(cat.id)} style={{background:filterCat===cat.id?cat.color+"20":C.surface,border:`1px solid ${filterCat===cat.id?cat.color+"55":C.border}`,borderRadius:5,color:filterCat===cat.id?cat.color:C.muted,padding:"6px 10px",fontFamily:mono,fontSize:10,fontWeight:500,transition:"all 0.12s"}}>{cat.label}</button>)}
          {!addingCat?<button onClick={()=>setAddingCat(true)} style={{background:"none",border:`1px dashed ${C.border}`,borderRadius:5,color:C.muted,padding:"6px 10px",fontFamily:mono,fontSize:10}}>+ New category</button>:
          <span style={{display:"flex",gap:4}}>
            <input autoFocus value={newCatDraft} onChange={e=>setNewCatDraft(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addCategory();}if(e.key==="Escape"){setAddingCat(false);setNewCatDraft("");}}} placeholder="Category name…"
              style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:5,padding:"6px 8px",color:C.text,fontFamily:mono,fontSize:10,width:120}}/>
            <button onClick={addCategory} style={{background:C.blue+"20",border:`1px solid ${C.blue}55`,borderRadius:5,color:C.blue,padding:"6px 10px",fontFamily:mono,fontSize:10}}>Add</button>
          </span>}
        </div>
      </div>
      <div style={{flex:1,overflowY:"auto",display:"flex",flexDirection:"column",gap:8}}>
        {filtered.length===0&&<div style={{fontFamily:mono,fontSize:11,color:C.faint,textAlign:"center",paddingTop:20}}>No entries yet</div>}
        {filtered.map(n=>{const cats=getEntryCats(n);const col=catColor(cats[0],categories);const isSel=sel?.id===n.id&&showDetail&&!isMobile;const stat=n.status||"in-progress";const bgA=STATUS_BG_ALPHA[stat],hovA=STATUS_HOVER_ALPHA[stat];return(
          <div key={n.id} onClick={()=>openNote(n)} style={{background:isSel?col+"2a":col+bgA,...statusBorderStyle(stat,col),boxShadow:isSel?`0 0 0 1px ${col}55`:"none",borderRadius:7,padding:"12px 14px",cursor:"pointer",transition:"all 0.12s"}}
            onMouseEnter={e2=>{if(!isSel)e2.currentTarget.style.background=col+hovA;}} onMouseLeave={e2=>{if(!isSel)e2.currentTarget.style.background=col+bgA;}}>
            <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap",marginBottom:4}}>
              <span style={{fontFamily:serif,fontSize:14,color:C.text,fontWeight:600}}>{n.title}</span>
              {cats.length>0&&<Pill label={categories.find(c=>c.id===cats[0])?.label||cats[0]} color={col} small/>}
              {cats.length>1&&<Pill label={`+${cats.length-1}`} color={C.muted} small/>}
              <LockBadge lockedBy={n.lockedBy} small/>
            </div>
            <div style={{fontFamily:mono,fontSize:10,color:C.muted,marginBottom:6}}>{n.date}</div>
            <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{n.tags.map(t=><Pill key={t} label={t} color={C.muted} small/>)}</div>
          </div>
        );})}
      </div>
      {/* Mobile: sheet */}
      {isMobile&&<Sheet open={showDetail} onClose={()=>{setShowDetail(false);setCreating(false);setEditing(false);}} title={creating?"New Entry":sel?.title||""}>{detailContent}</Sheet>}
      {/* Desktop: inline */}
      {!isMobile&&showDetail&&<div style={{position:"absolute",top:52,right:0,bottom:0,width:340,background:C.surface,borderLeft:`1px solid ${C.border}`,overflowY:"auto",padding:20,zIndex:10}}><button onClick={()=>{setShowDetail(false);setCreating(false);setEditing(false);}} style={{position:"absolute",top:16,right:16,background:"none",border:"none",color:C.muted,fontSize:18}}>✕</button>{detailContent}</div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// LAB REPORTS MODULE
// ═══════════════════════════════════════════════════════════════════════════════
const BLANK_REPORT=()=>({id:Date.now(),title:"",date:new Date().toISOString().split("T")[0],tags:[],method:"",dataTable:[["Sample","Value","Units"],["","",""],["","",""]],results:"",discussion:"",conclusion:"",linkedSpectra:[],linkedDbIds:[],aiSummary:null});
function DataTableEditor({table,onChange}){
  const addRow=()=>onChange([...table,Array(table[0]?.length||3).fill("")]);
  const addCol=()=>onChange(table.map(r=>[...r,""]));
  const removeRow=i=>{if(table.length<=1)return;onChange(table.filter((_,idx)=>idx!==i));};
  const setCell=(i,j,v)=>onChange(table.map((r,ri)=>r.map((c,ci)=>ri===i&&ci===j?v:c)));
  return<div style={{overflowX:"auto"}}><table style={{borderCollapse:"collapse",fontFamily:mono,fontSize:11,width:"100%"}}><tbody>{table.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j} style={{border:`1px solid ${C.border}`,padding:0}}><input value={cell} onChange={e=>setCell(i,j,e.target.value)} onKeyDown={e=>handleScriptKeyDown(e,cell,ev=>setCell(i,j,ev.target.value))} style={{background:i===0?C.surface+"cc":C.surface,border:"none",padding:"8px 9px",color:i===0?C.text:C.muted,fontFamily:mono,fontSize:11,fontWeight:i===0?600:400,width:"100%",minWidth:80}}/></td>)}<td style={{padding:"0 4px"}}><button onClick={()=>removeRow(i)} style={{background:"none",border:"none",color:C.faint,fontSize:12}}>✕</button></td></tr>)}</tbody></table><div style={{display:"flex",gap:6,marginTop:8}}><Btn onClick={addRow} accent={C.muted} small outlined>+ Row</Btn><Btn onClick={addCol} accent={C.muted} small outlined>+ Col</Btn></div></div>;
}
function LabReportsModule({dbEntries,reports,setReports,spectraResults,openId,onOpened,onNavigate,notes,username,isAdmin,annotations,onAddAnnotation,onRemoveAnnotation}){
  const {aliases:elemAliases}=useContext(ElementsContext);
  const [sel,setSel]=useState(null);const [mode,setMode]=useState("view");const [draft,setDraft]=useState(null);
  const [showLink,setShowLink]=useState(false);const [aiLoading,setAiLoading]=useState(false);
  const [showDetail,setShowDetail]=useState(false);
  const [pendingSave,setPendingSave]=useState(null);
  const [suggestData,setSuggestData]=useState(null);
  const [manualLinkOpen,setManualLinkOpen]=useState(false);
  const isMobile=useIsMobile();
  const startNew=()=>{setDraft({...BLANK_REPORT(),tagsStr:"",createdBy:username||"",lockedBy:null});setSel(null);setMode("new");setShowDetail(true);};
  const toggleLock=()=>{
    if(!isAdmin||!sel)return;
    const willLock=!sel.lockedBy;
    const u={...sel,lockedBy:willLock?username:null};
    setReports(p=>p.map(r=>r.id===sel.id?u:r));setSel(u);
    logActivity("reports",willLock?"locked":"unlocked",sel.title,username);
  };
  useEffect(()=>{
    if(openId==null)return;
    const r=reports.find(x=>x.id===openId);
    if(r){setSel(r);setMode("view");setShowDetail(true);}
    onOpened&&onOpened();
  },[openId]);
  const startEdit=()=>{setDraft({...sel,tagsStr:sel.tags.join(", ")});setMode("edit");};
  const finalizeSave=saved=>{
    if(mode==="new"){setReports(p=>[saved,...p]);setSel(saved);logActivity("reports","added",saved.title,username);}
    else{setReports(p=>p.map(r=>r.id===saved.id?saved:r));setSel(saved);logActivity("reports","edited",saved.title,username);}
    setMode("view");
  };
  const saveReport=()=>{
    if(!draft?.title?.trim())return;
    const saved={...draft,tags:draft.tagsStr.split(",").map(t=>t.trim()).filter(Boolean)};
    delete saved.tagsStr;
    const text=[saved.title,saved.method,saved.results,saved.discussion,saved.conclusion,(saved.tags||[]).join(" ")];
    const els=elementsMentionedIn(elemAliases,...text).filter(el=>!(saved.linkedElements||[]).includes(el.n));
    const dbM=entriesMentionedIn(dbEntries,"name",null,...text).filter(e=>!(saved.linkedDbIds||[]).includes(e.id));
    const repM=entriesMentionedIn(reports,"title",saved.id,...text).filter(r=>!(saved.linkedReportIds||[]).includes(r.id));
    const noteM=entriesMentionedIn(notes,"title",null,...text).filter(n=>!(saved.linkedNoteIds||[]).includes(n.id));
    const allDb=(dbEntries||[]).filter(e=>!(saved.linkedDbIds||[]).includes(e.id));
    const allRep=reports.filter(r=>r.id!==saved.id&&!(saved.linkedReportIds||[]).includes(r.id));
    const allNote=(notes||[]).filter(n=>!(saved.linkedNoteIds||[]).includes(n.id));
    if(els.length+dbM.length+repM.length+noteM.length===0){finalizeSave(saved);return;}
    setPendingSave(saved);
    setSuggestData({elements:els,dbEntries:dbM,reports:repM,notes:noteM,allDb,allRep,allNote});
  };
  const confirmSuggested=sel2=>{
    const merged={...pendingSave,
      linkedElements:[...new Set([...(pendingSave.linkedElements||[]),...sel2.elements])],
      linkedDbIds:[...new Set([...(pendingSave.linkedDbIds||[]),...sel2.db])],
      linkedReportIds:[...new Set([...(pendingSave.linkedReportIds||[]),...sel2.reports])],
      linkedNoteIds:[...new Set([...(pendingSave.linkedNoteIds||[]),...sel2.notes])],
    };
    finalizeSave(merged);setPendingSave(null);setSuggestData(null);
  };
  const skipSuggested=()=>{finalizeSave(pendingSave);setPendingSave(null);setSuggestData(null);};
  const addManualLinks=sel2=>{
    if(!sel)return;
    if(sel.lockedBy&&!isAdmin){setManualLinkOpen(false);return;}
    const u={...sel,
      linkedElements:[...new Set([...(sel.linkedElements||[]),...sel2.elements])],
      linkedDbIds:[...new Set([...(sel.linkedDbIds||[]),...sel2.db])],
      linkedReportIds:[...new Set([...(sel.linkedReportIds||[]),...sel2.reports])],
      linkedNoteIds:[...new Set([...(sel.linkedNoteIds||[]),...sel2.notes])],
    };
    setReports(p=>p.map(r=>r.id===sel.id?u:r));setSel(u);setManualLinkOpen(false);
  };
  const deleteReport=()=>{
    if(sel?.lockedBy&&!isAdmin)return;
    setReports(p=>p.filter(r=>r.id!==sel.id));
    logActivity("reports","deleted",sel.title,username);
    setSel(null);setShowDetail(false);setMode("view");
  };
  const confirmLinks=(selS,selD)=>{if(sel?.lockedBy&&!isAdmin){setShowLink(false);return;}const u={...sel,linkedSpectra:[...new Set([...(sel.linkedSpectra||[]),...selS])],linkedDbIds:[...new Set([...(sel.linkedDbIds||[]),...selD])]};setReports(p=>p.map(r=>r.id===sel.id?u:r));setSel(u);setShowLink(false);};
  const aiReview=async()=>{if(!sel)return;setAiLoading(true);const content=`Title:${sel.title}\nMethod:${sel.method}\nResults:${sel.results}\nDiscussion:${sel.discussion}\nConclusion:${sel.conclusion}`;try{const t=await callClaude("You are a chemistry tutor reviewing a first-year lab report. Give a concise review (4-5 sentences): what is done well, any scientific errors, one suggestion, one follow-up question.",[{role:"user",content}]);const u={...sel,aiSummary:t};setReports(p=>p.map(r=>r.id===sel.id?u:r));setSel(u);}catch{}setAiLoading(false);};
  const linkedDb=dbEntries.filter(e=>sel?.linkedDbIds?.includes(e.id));
  const linkedSp=spectraResults.filter(s=>sel?.linkedSpectra?.includes(s.id));

  const repLocked=!!sel?.lockedBy;
  const repCanEdit=!repLocked||isAdmin;
  const viewContent=sel&&mode==="view"&&(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:8}}>
        <div><div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginBottom:4}}><span style={{fontFamily:serif,fontSize:19,color:C.text,fontWeight:700}}>{sel.title}</span><LockBadge lockedBy={sel.lockedBy}/></div><div style={{fontFamily:mono,fontSize:10,color:C.muted}}>{sel.date}{sel.createdBy?` · by ${sel.createdBy}`:""}</div>{sel.tags?.length>0&&<div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:8}}>{sel.tags.map(t=><Pill key={t} label={t} color={C.teal} small/>)}</div>}</div>
        <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
          {repCanEdit&&<Btn onClick={()=>setShowLink(true)} accent={C.teal} small>⇢ Links</Btn>}
          {repCanEdit&&<Btn onClick={()=>setManualLinkOpen(true)} accent={C.orange} small outlined>+ Add link</Btn>}
          {repCanEdit&&<Btn onClick={startEdit} accent={C.blue} small>Edit</Btn>}
          {repCanEdit&&<Btn onClick={deleteReport} accent="#f87171" small outlined>Delete</Btn>}
          {isAdmin&&<LockToggleBtn locked={repLocked} onToggle={toggleLock}/>}
        </div>
      </div>
      <div style={{fontFamily:mono,fontSize:9,color:C.faint}}>💡 Select any text below to add a note.</div>
      {(linkedDb.length>0||linkedSp.length>0)&&<Card style={{padding:12}}><SLabel accent={C.teal}>Linked Entries</SLabel><div style={{display:"flex",gap:7,flexWrap:"wrap"}}>{linkedDb.map(e=><div key={e.id} style={{display:"flex",alignItems:"center",gap:6,background:C.green+"12",border:`1px solid ${C.green}30`,borderRadius:6,padding:"5px 9px"}}><span style={{width:5,height:5,borderRadius:"50%",background:C.green,display:"inline-block"}}/><span style={{fontFamily:mono,fontSize:10,color:C.muted}}>{e.name}</span></div>)}{linkedSp.map(s=><div key={s.id} style={{display:"flex",alignItems:"center",gap:6,background:C.blue+"12",border:`1px solid ${C.blue}30`,borderRadius:6,padding:"5px 9px"}}><span style={{width:5,height:5,borderRadius:"50%",background:C.blue,display:"inline-block"}}/><span style={{fontFamily:mono,fontSize:10,color:C.muted}}>{s.name}</span></div>)}</div></Card>}
      <ElementMentionPills elements={elementsMentionedIn(elemAliases,sel.title,sel.method,sel.results,sel.discussion,sel.conclusion,(sel.tags||[]).join(" "))} onNavigate={onNavigate}/>
      <LinkedEntriesDisplay entry={sel} dbEntries={dbEntries} reports={reports} notes={notes} onNavigate={onNavigate}/>
      {sel.method&&<Card style={{padding:14}}><SLabel accent={C.purple}>Method</SLabel><AnnotatableText text={sel.method} anns={annotations} entryType="reports" entryId={sel.id} field="method" username={username} onAdd={onAddAnnotation} onRemove={onRemoveAnnotation} accent={C.purple} style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.9,whiteSpace:"pre-wrap"}}/></Card>}
      {sel.dataTable?.length>0&&<Card style={{padding:14}}><SLabel accent={C.yellow}>Raw Data</SLabel><div style={{overflowX:"auto"}}><table style={{borderCollapse:"collapse",fontFamily:mono,fontSize:11,width:"100%"}}><tbody>{sel.dataTable.map((row,i)=><tr key={i} style={{background:i===0?C.surface+"aa":"transparent"}}>{row.map((cell,j)=><td key={j} style={{padding:"8px 10px",color:i===0?C.text:C.muted,fontWeight:i===0?600:400,border:`1px solid ${C.border}30`}}>{cell}</td>)}</tr>)}</tbody></table></div></Card>}
      {sel.results&&<Card style={{padding:14}}><SLabel accent={C.green}>Results</SLabel><AnnotatableText text={sel.results} anns={annotations} entryType="reports" entryId={sel.id} field="results" username={username} onAdd={onAddAnnotation} onRemove={onRemoveAnnotation} accent={C.green} style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.9,whiteSpace:"pre-wrap"}}/></Card>}
      {sel.discussion&&<Card style={{padding:14}}><SLabel accent={C.orange}>Discussion</SLabel><AnnotatableText text={sel.discussion} anns={annotations} entryType="reports" entryId={sel.id} field="discussion" username={username} onAdd={onAddAnnotation} onRemove={onRemoveAnnotation} accent={C.orange} style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.9,whiteSpace:"pre-wrap"}}/></Card>}
      {sel.conclusion&&<Card style={{padding:14,borderLeft:`3px solid ${C.teal}`}}><SLabel accent={C.teal}>Conclusion</SLabel><AnnotatableText text={sel.conclusion} anns={annotations} entryType="reports" entryId={sel.id} field="conclusion" username={username} onAdd={onAddAnnotation} onRemove={onRemoveAnnotation} accent={C.teal} style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.9,whiteSpace:"pre-wrap"}}/></Card>}
      {sel.aiSummary?<Card style={{padding:14,border:`1px solid ${C.purple}33`,borderLeft:`3px solid ${C.purple}`}}><SLabel accent={C.purple}>AI Review</SLabel><p style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.8}}>{sel.aiSummary}</p></Card>:<Btn onClick={aiReview} disabled={aiLoading} accent={C.purple} small full>{aiLoading?"Reviewing…":"✦ Get AI report review"}</Btn>}
    </div>
  );

  const editContent=draft&&(mode==="new"||mode==="edit")&&(
    <div style={{display:"flex",flexDirection:"column",gap:12}}>
      <div style={{display:"grid",gridTemplateColumns:"1fr auto",gap:8}}><Input value={draft.title} onChange={e=>setDraft(d=>({...d,title:e.target.value}))} placeholder="Report title…" style={{fontFamily:serif,fontSize:14}}/><Input value={draft.date} onChange={e=>setDraft(d=>({...d,date:e.target.value}))} style={{width:130}}/></div>
      <Input value={draft.tagsStr} onChange={e=>setDraft(d=>({...d,tagsStr:e.target.value}))} placeholder="Tags (comma-separated)…"/>
      <div><SLabel accent={C.purple}>Method</SLabel><Textarea value={draft.method} onChange={e=>setDraft(d=>({...d,method:e.target.value}))} placeholder="Procedure…" rows={5}/></div>
      <div><SLabel accent={C.yellow}>Raw Data</SLabel><DataTableEditor table={draft.dataTable} onChange={t=>setDraft(d=>({...d,dataTable:t}))}/></div>
      <div><SLabel accent={C.green}>Results</SLabel><Textarea value={draft.results} onChange={e=>setDraft(d=>({...d,results:e.target.value}))} rows={4}/></div>
      <div><SLabel accent={C.orange}>Discussion</SLabel><Textarea value={draft.discussion} onChange={e=>setDraft(d=>({...d,discussion:e.target.value}))} rows={4}/></div>
      <div><SLabel accent={C.teal}>Conclusion</SLabel><Textarea value={draft.conclusion} onChange={e=>setDraft(d=>({...d,conclusion:e.target.value}))} rows={3}/></div>
      <div style={{display:"flex",gap:8,paddingBottom:12}}><Btn onClick={saveReport} accent={C.green}>Save report</Btn><Btn onClick={()=>{setMode("view");if(!sel)setShowDetail(false);}} accent={C.muted} outlined>Cancel</Btn></div>
    </div>
  );

  return (
    <div style={{height:"100%",overflow:"hidden",display:"flex",flexDirection:"column",gap:12}}>
      {showLink&&sel&&<LinkPickerModal title="Link entries to this report" dbEntries={dbEntries} spectraResults={reports} currentLinkedSpectra={sel.linkedSpectra||[]} currentLinkedDbIds={sel.linkedDbIds||[]} onConfirm={confirmLinks} onClose={()=>setShowLink(false)}/>}
      {suggestData&&<LinkSuggestModal elements={suggestData.elements} dbEntries={suggestData.dbEntries} reports={suggestData.reports} notes={suggestData.notes} allDbEntries={suggestData.allDb} allReports={suggestData.allRep} allNotes={suggestData.allNote} excludeElements={pendingSave?.linkedElements||[]} onConfirm={confirmSuggested} onSkip={skipSuggested}/>}
      {manualLinkOpen&&sel&&<LinkSuggestModal mode="manage" allDbEntries={(dbEntries||[]).filter(e=>!(sel.linkedDbIds||[]).includes(e.id))} allReports={reports.filter(r=>r.id!==sel.id&&!(sel.linkedReportIds||[]).includes(r.id))} allNotes={(notes||[]).filter(n=>!(sel.linkedNoteIds||[]).includes(n.id))} excludeElements={sel.linkedElements||[]} onConfirm={addManualLinks} onSkip={()=>setManualLinkOpen(false)}/>}
      <Btn onClick={startNew} accent={C.teal} small>+ New report</Btn>
      <div style={{flex:1,overflowY:"auto",display:"flex",flexDirection:"column",gap:8}}>
        {reports.length===0&&<div style={{fontFamily:mono,fontSize:11,color:C.faint,textAlign:"center",paddingTop:20}}>No reports yet</div>}
        {reports.map(r=>{const isSel=sel?.id===r.id&&showDetail&&!isMobile;const hL=(r.linkedSpectra?.length||0)+(r.linkedDbIds?.length||0)>0;return(
          <div key={r.id} onClick={()=>{setSel(r);setMode("view");setShowDetail(true);}} style={{background:isSel?"#12172a":C.panel,border:`1px solid ${isSel?C.teal+"55":C.border}`,borderLeft:`3px solid ${isSel?C.teal:C.border}`,borderRadius:7,padding:"12px 14px",cursor:"pointer",transition:"all 0.12s"}}
            onMouseEnter={e2=>e2.currentTarget.style.background="#0e1220"} onMouseLeave={e2=>e2.currentTarget.style.background=C.panel}>
            <div style={{fontFamily:serif,fontSize:14,color:C.text,fontWeight:600,marginBottom:4}}>{r.title||"Untitled"}</div>
            <div style={{fontFamily:mono,fontSize:10,color:C.muted,marginBottom:6}}>{r.date}</div>
            <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{r.tags?.map(t=><Pill key={t} label={t} color={C.teal} small/>)}{hL&&<Pill label={`${(r.linkedSpectra?.length||0)+(r.linkedDbIds?.length||0)} links`} color={C.blue} small/>}<LockBadge lockedBy={r.lockedBy} small/></div>
          </div>
        );})}
      </div>
      {/* Mobile sheet */}
      {isMobile&&<Sheet open={showDetail} onClose={()=>{setShowDetail(false);}} title={mode==="new"?"New Report":mode==="edit"?"Edit Report":sel?.title||""}>{mode==="view"?viewContent:editContent}</Sheet>}
      {/* Desktop panel */}
      {!isMobile&&showDetail&&(
        <div style={{position:"absolute",top:52,right:0,bottom:0,width:420,background:C.surface,borderLeft:`1px solid ${C.border}`,overflowY:"auto",padding:20,zIndex:10}}>
          <button onClick={()=>setShowDetail(false)} style={{position:"absolute",top:16,right:16,background:"none",border:"none",color:C.muted,fontSize:18}}>✕</button>
          {mode==="view"?viewContent:editContent}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// FINDING SHITE MODULE (sections of links and text)
// ═══════════════════════════════════════════════════════════════════════════════
// Adds https:// if it's missing and returns the cleaned address, or null if it isn't
// a real http(s) web address (which also keeps javascript: links out of the page).
const normaliseUrl=raw=>{
  const s=raw.trim();
  try{
    const u=new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s)?s:`https://${s}`);
    return /^https?:$/.test(u.protocol)&&u.hostname.includes(".")?u.href:null;
  }catch{return null;}
};
const urlHost=url=>{try{return new URL(url).hostname.replace(/^www\./,"");}catch{return url;}};

function ResourceItemForm({kind,item,onSave,onCancel}){
  const [label,setLabel]=useState(item?.label||"");
  const [url,setUrl]=useState(item?.url||"");
  const [text,setText]=useState(item?.text||"");
  const [error,setError]=useState("");
  const save=()=>{
    if(kind==="text"){if(text.trim())onSave({text:text.trim()});return;}
    const clean=normaliseUrl(url);
    if(!clean){setError("That doesn't look like a web address.");return;}
    onSave({label:label.trim(),url:clean});
  };
  return (
    <div onKeyDown={e=>{if(e.key==="Escape")onCancel();if(e.key==="Enter"&&e.target.tagName==="INPUT"){e.preventDefault();save();}}} style={{display:"flex",flexDirection:"column",gap:8}}>
      {kind==="text"
        ?<Textarea value={text} onChange={e=>setText(e.target.value)} placeholder="Text…" rows={4}/>
        :<>
          <Input value={label} onChange={e=>setLabel(e.target.value)} placeholder="Name (optional)…"/>
          <Input value={url} onChange={e=>{setUrl(e.target.value);setError("");}} placeholder="Website address…"/>
        </>}
      {error&&<div style={{fontFamily:mono,fontSize:10,color:C.red}}>{error}</div>}
      <div style={{display:"flex",gap:8}}>
        <Btn onClick={save} accent={C.teal} small>Save</Btn>
        <Btn onClick={onCancel} accent={C.muted} small outlined>Cancel</Btn>
      </div>
    </div>
  );
}

function ResourceSection({section,isAdmin,onUpdate,onDelete,onToggleLock}){
  const [form,setForm]=useState(null); // {kind, item?}: the item being added or edited
  const canEdit=!section.lockedBy||isAdmin;
  const items=section.items||[];
  const saveItem=fields=>{
    const next=form.item
      ?items.map(i=>i.id===form.item.id?{...i,...fields}:i)
      :[...items,{id:Date.now(),kind:form.kind,...fields}];
    onUpdate({items:next},`${form.item?"edited":"added"} ${form.kind}`);
    setForm(null);
  };
  const removeItem=i=>{
    if(!window.confirm("Remove this from the section?"))return;
    onUpdate({items:items.filter(x=>x.id!==i.id)},`removed ${i.kind}`);
  };
  const iconBtn={background:"none",border:"none",color:C.muted,fontSize:12,padding:"2px 5px",flexShrink:0};
  return (
    <Card style={{padding:14,borderLeft:`3px solid ${C.teal}`,display:"flex",flexDirection:"column",gap:10,minWidth:0}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <EditableText value={section.title} onSave={v=>{if(v.trim())onUpdate({title:v.trim()},"renamed");}} readOnly={!canEdit} style={{fontFamily:serif,fontSize:15,fontWeight:600,color:C.text}}/>
        <LockBadge lockedBy={section.lockedBy} small/>
      </div>
      {items.map(i=>form?.item?.id===i.id
        ?<ResourceItemForm key={i.id} kind={i.kind} item={i} onSave={saveItem} onCancel={()=>setForm(null)}/>
        :<div key={i.id} style={{display:"flex",alignItems:"flex-start",gap:6,textAlign:"left"}}>
          <div style={{flex:1,minWidth:0}}>
            {i.kind==="link"
              ?<a href={i.url} target="_blank" rel="noopener noreferrer" style={{display:"block",fontFamily:mono,fontSize:12,color:C.teal,lineHeight:1.5,overflowWrap:"anywhere"}}>
                {i.label||urlHost(i.url)} ↗
                {i.label&&<span style={{display:"block",fontSize:10,color:C.muted}}>{urlHost(i.url)}</span>}
              </a>
              :<div style={{fontFamily:mono,fontSize:12,color:C.text,lineHeight:1.7,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{i.text}</div>}
          </div>
          {canEdit&&<>
            <button onClick={()=>setForm({kind:i.kind,item:i})} aria-label="Edit" style={iconBtn}>✎</button>
            <button onClick={()=>removeItem(i)} aria-label="Remove" style={iconBtn}>✕</button>
          </>}
        </div>)}
      {form&&!form.item&&<ResourceItemForm kind={form.kind} onSave={saveItem} onCancel={()=>setForm(null)}/>}
      {canEdit&&!form&&<div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        <Btn onClick={()=>setForm({kind:"link"})} accent={C.teal} small outlined>+ Website</Btn>
        <Btn onClick={()=>setForm({kind:"text"})} accent={C.teal} small outlined>+ Text</Btn>
        <span style={{flex:1}}/>
        {isAdmin&&<LockToggleBtn locked={!!section.lockedBy} onToggle={onToggleLock}/>}
        <Btn onClick={onDelete} accent={C.red} small outlined>Delete section</Btn>
      </div>}
    </Card>
  );
}

function ResourcesModule({sections,setSections,username,isAdmin}){
  const [search,setSearch]=useState("");
  const [adding,setAdding]=useState(false);
  const [newTitle,setNewTitle]=useState("");
  const q=search.trim().toLowerCase();
  const hits=v=>!!v&&v.toLowerCase().includes(q);
  const titleHit=s=>hits(s.title)?1:0;
  // Sections whose name matches come first, then ones that only match inside.
  const shown=!q?sections:sections
    .filter(s=>hits(s.title)||(s.items||[]).some(i=>hits(i.label)||hits(i.url)||hits(i.text)))
    .sort((a,b)=>titleHit(b)-titleHit(a));
  const addSection=()=>{
    const title=newTitle.trim();
    if(!title)return;
    setSections(p=>[{id:Date.now(),title,items:[],createdBy:username||"",lockedBy:null},...p]);
    logActivity("resources","added",title,username);
    setNewTitle("");setAdding(false);
  };
  const updateSection=(s,patch,what)=>{
    if(s.lockedBy&&!isAdmin)return;
    setSections(p=>p.map(x=>x.id===s.id?{...x,...patch}:x));
    logActivity("resources","edited",`${s.title} — ${what}`,username);
  };
  const deleteSection=s=>{
    if(s.lockedBy&&!isAdmin)return;
    if(!window.confirm(`Delete "${s.title}" and everything in it?`))return;
    setSections(p=>p.filter(x=>x.id!==s.id));
    logActivity("resources","deleted",s.title,username);
  };
  const toggleLock=s=>{
    const willLock=!s.lockedBy;
    setSections(p=>p.map(x=>x.id===s.id?{...x,lockedBy:willLock?username:null}:x));
    logActivity("resources",willLock?"locked":"unlocked",s.title,username);
  };
  return (
    <div style={{display:"flex",flexDirection:"column",gap:12,height:"100%",minHeight:0}}>
      <div style={{display:"flex",gap:8,alignItems:"center"}}>
        <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search sections…" style={{flex:1,minWidth:0,width:"auto",fontSize:12,padding:"9px 13px"}}/>
        {!adding&&<div style={{flexShrink:0,whiteSpace:"nowrap"}}><Btn onClick={()=>setAdding(true)} accent={C.teal} small>+ New section</Btn></div>}
      </div>
      {adding&&<div onKeyDown={e=>{if(e.key==="Escape"){setAdding(false);setNewTitle("");}if(e.key==="Enter"){e.preventDefault();addSection();}}} style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
        <Input value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder="Section name…" style={{flex:1,minWidth:160,width:"auto",fontSize:12,padding:"9px 13px"}}/>
        <Btn onClick={addSection} accent={C.teal} small>Add</Btn>
        <Btn onClick={()=>{setAdding(false);setNewTitle("");}} accent={C.muted} small outlined>Cancel</Btn>
      </div>}
      <div style={{flex:1,minHeight:0,overflowY:"auto"}}>
        {shown.length===0&&<div style={{fontFamily:mono,fontSize:11,color:C.faint,textAlign:"center",paddingTop:20}}>{q?`Nothing found for “${search.trim()}”.`:"No sections yet"}</div>}
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(min(100%,300px),1fr))",gap:12,alignItems:"start"}}>
          {shown.map(s=><ResourceSection key={s.id} section={s} isAdmin={isAdmin} onUpdate={(patch,what)=>updateSection(s,patch,what)} onDelete={()=>deleteSection(s)} onToggleLock={()=>toggleLock(s)}/>)}
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// YMULA TREE MODULE (formulas linked through the quantities they share)
// ═══════════════════════════════════════════════════════════════════════════════
// The maths (parser, rearranging, route finding, units, formatting) is ported from
// the standalone prototype. Formulas are products of powers ("monomials"), so
// solving for any one quantity is a straight rearrangement. Built-in quantities and
// formulas live in code; users' own ones come from priabora_ymula via App's props.
const YM_SUP = {"0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹","-":"⁻","−":"⁻",".":"·"};
const ymSup = s => String(s).split("").map(ch => YM_SUP[ch] ?? ch).join("");
// 4 significant figures; scientific notation outside 10⁻³ … 10³.
function ymFmt(x){
  if (x==null || !isFinite(x)) return "—";
  if (x===0) return "0";
  let e = Math.floor(Math.log10(Math.abs(x)));
  let s;
  if (e>=-3 && e<=3) s = x.toPrecision(4);
  else {
    let m = (x/Math.pow(10,e)).toPrecision(4);
    if (Math.abs(parseFloat(m))>=10){ e+=1; m=(x/Math.pow(10,e)).toPrecision(4); }
    s = m + " × 10" + ymSup(e);
  }
  return s.replace(/^-/, "−");
}
// Reads "2.5", "6.0e23", "6.0×10^23" or "6.0 x 10-3". null if empty, NaN if not a number.
function ymParseNum(s){
  if (s==null) return null;
  let t = String(s).trim().replace(/\s+/g,"").replace(/−/g,"-").replace(/,/g,"");
  if (!t) return null;
  t = t.replace(/(?:[×x*]10\^?)([+-]?\d+)$/i, "e$1");
  const v = Number(t);
  return isFinite(v) ? v : NaN;
}

// Built-in quantities. The first unit is the working unit; [label, factor, offset].
const YM_BUILTIN_Q = [
  {key:"m",  sym:"m",  name:"Mass", units:[["g",1],["mg",1e-3],["kg",1e3]]},
  {key:"M",  sym:"M",  name:"Molar mass", units:[["g mol⁻¹",1]]},
  {key:"n",  sym:"n",  name:"Amount", units:[["mol",1],["mmol",1e-3]]},
  {key:"V",  sym:"V",  name:"Volume", units:[["dm³",1],["cm³",1e-3],["m³",1e3]]},
  {key:"c",  sym:"c",  name:"Concentration", units:[["mol dm⁻³",1],["mmol dm⁻³",1e-3]]},
  {key:"N",  sym:"N",  name:"Particles", units:[["",1]]},
  {key:"NA", sym:"Nₐ", name:"Avogadro constant", units:[["mol⁻¹",1]], value:6.02214076e23},
  {key:"rho",sym:"ρ",  name:"Density", units:[["g dm⁻³",1],["g cm⁻³",1e3]]},
  {key:"P",  sym:"P",  name:"Pressure", units:[["kPa",1],["Pa",1e-3],["atm",101.325],["bar",100]]},
  {key:"T",  sym:"T",  name:"Temperature", units:[["K",1],["°C",1,273.15]]},
  {key:"R",  sym:"R",  name:"Gas constant", units:[["J K⁻¹ mol⁻¹",1]], value:8.314},
  {key:"q",  sym:"q",  name:"Heat energy", units:[["J",1],["kJ",1e3]]},
  {key:"cs", sym:"cₚ", name:"Specific heat cap.", units:[["J g⁻¹ K⁻¹",1]]},
  {key:"dT", sym:"ΔT", name:"Temp. change", units:[["K",1],["°C",1]]},
  {key:"A",  sym:"A",  name:"Absorbance", units:[["",1]]},
  {key:"eps",sym:"ε",  name:"Molar abs. coeff.", units:[["dm³ mol⁻¹ cm⁻¹",1]]},
  {key:"l",  sym:"l",  name:"Path length", units:[["cm",1],["mm",0.1]]},
  {key:"H",  sym:"[H⁺]", name:"H⁺ concentration", units:[["mol dm⁻³",1]]},
  {key:"pH", sym:"pH", name:"pH", units:[["",1]]},
  {key:"E",  sym:"E",  name:"Photon energy", units:[["J",1]]},
  {key:"h",  sym:"h",  name:"Planck constant", units:[["J s",1]], value:6.62607015e-34},
  {key:"nu", sym:"ν",  name:"Frequency", units:[["Hz",1]]},
  {key:"lam",sym:"λ",  name:"Wavelength", units:[["m",1],["nm",1e-9]]},
  {key:"c0", sym:"c₀", name:"Speed of light", units:[["m s⁻¹",1]], value:2.99792458e8},
];
const YM_BUILTIN_F = [
  {id:"b-mass",  name:"Moles from mass", text:"n = m / M"},
  {id:"b-conc",  name:"Concentration", text:"c = n / V"},
  {id:"b-avo",   name:"Particles", text:"n = N / NA"},
  {id:"b-dens",  name:"Density", text:"rho = m / V"},
  {id:"b-gas",   name:"Ideal gas (P in kPa, V in dm³)", text:"P * V = n * R * T"},
  {id:"b-heat",  name:"Heat", text:"q = m * cs * dT"},
  {id:"b-beer",  name:"Beer–Lambert", text:"A = eps * c * l"},
  {id:"b-acid",  name:"Strong monoprotic acid", text:"H = c"},
  {id:"b-ph",    name:"pH", special:"ph"},
  {id:"b-planck",name:"Planck", text:"E = h * nu"},
  {id:"b-wave",  name:"Wave equation", text:"c0 = lam * nu"},
];
// Starting positions in the tree for the built-ins; custom ones are placed near their neighbours.
const YM_QHOME = {m:[330,150],M:[140,170],n:[330,340],N:[80,330],NA:[80,490],c:[660,340],V:[560,510],rho:[650,160],
  P:[240,650],T:[400,680],R:[160,560],q:[490,10],cs:[180,30],dT:[330,-40],A:[930,250],eps:[940,430],l:[830,480],
  H:[830,140],pH:[1020,110],E:[1140,480],h:[1160,620],nu:[970,580],lam:[1020,730],c0:[830,710]};
const YM_FHOME = {"b-mass":[240,250],"b-conc":[520,410],"b-avo":[180,410],"b-dens":[500,240],"b-gas":[380,550],"b-heat":[330,60],
  "b-beer":[800,340],"b-acid":[750,230],"b-ph":[930,120],"b-planck":[1070,540],"b-wave":[920,650]};

// ── Formula parsing (× and ÷ only, brackets, powers) ──
function ymTokenize(s){
  const out=[]; const re=/\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z][A-Za-z0-9_]*)|(\S))/y;
  let i=0;
  while (i < s.length){
    re.lastIndex=i; const m=re.exec(s);
    if (!m) break;
    i = re.lastIndex;
    if (m[1]!=null) out.push({num:parseFloat(m[1]), raw:m[1]});
    else if (m[2]!=null) out.push({id:m[2]});
    else { let op=m[3]; if (op==="×"||op==="·") op="*"; if (op==="÷") op="/"; if (op==="−") op="-"; out.push({op}); }
  }
  return out;
}
const ymMono = (k,p) => ({k, p});
function ymMul(a,b){ const p={...a.p}; for (const [v,e] of Object.entries(b.p)) p[v]=(p[v]||0)+e; return ymMono(a.k*b.k, p); }
function ymPow(a,n){ const p={}; for (const [v,e] of Object.entries(a.p)) p[v]=e*n; return ymMono(Math.pow(a.k,n), p); }
function ymParseSide(tokens){
  let i=0;
  const peek=()=>tokens[i], next=()=>tokens[i++];
  const pm = () => { throw new Error("Only × and ÷ formulas work for now, so leave out + and −."); };
  function expr(){
    let m=factor();
    while (i<tokens.length){
      const t=peek();
      if (t.op==="*"){ next(); m=ymMul(m,factor()); }
      else if (t.op==="/"){ next(); m=ymMul(m,ymPow(factor(),-1)); }
      else if (t.num!=null || t.id || t.op==="(") m=ymMul(m,factor());
      else break;
    }
    return m;
  }
  function factor(){
    let m=primary();
    if (peek() && peek().op==="^"){
      next(); let sign=1;
      if (peek() && peek().op==="-"){ next(); sign=-1; }
      const t=next();
      if (!t || t.num==null) throw new Error("Put a number after ^, like r^2.");
      m=ymPow(m, sign*t.num);
    }
    return m;
  }
  function primary(){
    const t=next();
    if (!t) throw new Error("Something is missing on one side of the = sign.");
    if (t.num!=null) return ymMono(t.num,{});
    if (t.id) return ymMono(1,{[t.id]:1});
    if (t.op==="("){ const m=expr(); const c=next(); if (!c || c.op!==")") throw new Error("A bracket isn't closed."); return m; }
    if (t.op==="+"||t.op==="-") pm();
    throw new Error("The formula can't use “"+t.op+"”.");
  }
  const m=expr();
  if (i<tokens.length){ const t=tokens[i]; if (t.op==="+"||t.op==="-") pm(); if (t.op===")") throw new Error("There's an extra closing bracket."); throw new Error("The formula can't use “"+(t.op||"")+"”."); }
  return m;
}
function ymParseFormula(text){
  const parts=String(text||"").split("=");
  if (parts.length!==2) throw new Error("Write it with one = sign, like n = m / M.");
  const L=ymParseSide(ymTokenize(parts[0])), Rr=ymParseSide(ymTokenize(parts[1]));
  const k=L.k/Rr.k; const p={...L.p};
  for (const [v,e] of Object.entries(Rr.p)) p[v]=(p[v]||0)-e;
  for (const v of Object.keys(p)) if (Math.abs(p[v])<1e-12) delete p[v];
  const vars=Object.keys(p);
  if (vars.length<2) throw new Error("A formula needs at least two quantities that don't cancel out.");
  if (!(k>0 && isFinite(k))) throw new Error("The numbers in this formula don't work out.");
  for (const v of vars) if (v.length>16) throw new Error("Keep quantity codes to 16 characters or fewer.");
  return {k,p,vars};
}
// Pretty version of a typed formula, using each quantity's symbol.
function ymDisplayText(text, reg){
  const T=ymTokenize(text); let out="", prevAtom=false;
  for (let i=0;i<T.length;i++){
    const t=T[i];
    if (t.id || t.num!=null){ if (prevAtom) out+=" "; out+= t.id ? reg.qOf(t.id).sym : t.raw; prevAtom=true; continue; }
    if (t.op==="("){ if (prevAtom) out+=" "; out+="("; prevAtom=false; continue; }
    if (t.op===")"){ out+=")"; prevAtom=true; continue; }
    if (t.op==="*") continue;
    if (t.op==="/"){ out+=" / "; prevAtom=false; continue; }
    if (t.op==="="){ out+=" = "; prevAtom=false; continue; }
    if (t.op==="^"){ let s=""; if (T[i+1] && T[i+1].op==="-"){ s="-"; i++; } if (T[i+1] && T[i+1].num!=null){ s+=T[i+1].raw; i++; } out+=ymSup(s); continue; }
    out+=t.op; prevAtom=false;
  }
  return out.replace(/\s+/g," ").trim();
}
function ymCompile(def, custom, reg){
  if (def.special==="ph") return {...def, kind:"ph", vars:["pH","H"], display:"pH = −log[H⁺]", custom:false};
  const r=ymParseFormula(def.text);
  return {...def, kind:"mono", k:r.k, p:r.p, vars:r.vars, display:ymDisplayText(def.text, reg), custom:!!custom};
}
// Built-ins plus the users' own quantities and formulas. Formulas that no longer parse are skipped.
function ymBuildRegistry(customQ, customF){
  const Q=new Map(YM_BUILTIN_Q.map(q=>[q.key,q]));
  for (const v of customQ){
    const k=String(v.key||v.id);
    if (!Q.has(k)) Q.set(k,{key:k, sym:String(v.sym||k), name:String(v.name||k), units:[[String(v.unit||""),1]], value:(typeof v.value==="number" && isFinite(v.value)) ? v.value : undefined, custom:true, own:true, item:v});
  }
  const reg={Q, F:[]};
  reg.qOf = key => Q.get(key) || {key, sym:key, name:key, units:[["",1]], custom:true};
  reg.isConst = key => reg.qOf(key).value != null;
  reg.F = YM_BUILTIN_F.map(d=>ymCompile(d,false,reg));
  for (const d of customF){
    try {
      const f=ymCompile({id:String(d.id), name:String(d.name||"Custom formula"), text:String(d.text||"")}, true, reg);
      f.item=d;
      for (const v of f.vars) if (!Q.has(v)) Q.set(v,{key:v, sym:v, name:v, units:[["",1]], custom:true});
      reg.F.push(f);
    } catch { /* a formula that no longer parses is left out of the tree */ }
  }
  for (const f of reg.F) if (f.kind==="mono") f.display=ymDisplayText(f.text, reg);
  return reg;
}

// ── Solving one step ──
function ymMonoForm(f,x){
  const px=f.p[x];
  return {K:Math.pow(f.k,-1/px), parts:f.vars.filter(v=>v!==x).map(v=>({key:v, e:-f.p[v]/px}))};
}
function ymRenderForm(form, show, joiner){
  const num=form.parts.filter(p=>p.e>0), den=form.parts.filter(p=>p.e<0);
  const n=num.map(p=>show(p.key,p.e));
  if (Math.abs(form.K-1)>1e-12) n.unshift(ymFmt(form.K));
  const ns = n.length ? n.join(joiner) : "1";
  if (!den.length) return ns;
  const d=den.map(p=>show(p.key,-p.e));
  return ns + " / " + (d.length>1 ? "("+d.join(joiner)+")" : d[0]);
}
const ymEStr = e => ymSup(Math.round(e*1000)/1000);
const ymUnitOf = (reg,key) => reg.qOf(key).units[0][0];
const ymValStr = (reg,key,v) => { const u=ymUnitOf(reg,key); return ymFmt(v)+(u?" "+u:""); };
// {sym, sub, val}: the rearranged formula, the values put in, and the result (working units).
function ymStepView(reg, f, t, vals){
  const have = f.vars.filter(v=>v!==t).every(v=>vals[v]!=null && isFinite(vals[v]));
  if (f.kind==="ph"){
    if (t==="pH") return {sym:"pH = −log[H⁺]", sub: have ? "pH = −log("+ymFmt(vals.H)+")" : null, val: have ? -Math.log10(vals.H) : null};
    return {sym:"[H⁺] = 10"+ymSup("-pH"), sub: have ? "[H⁺] = 10^(−"+ymFmt(vals.pH)+")" : null, val: have ? Math.pow(10,-vals.pH) : null};
  }
  const qOf=reg.qOf;
  const form=ymMonoForm(f,t);
  const sym = qOf(t).sym + " = " + ymRenderForm(form, (k,e)=> e===1 ? qOf(k).sym : e===0.5 ? "√"+qOf(k).sym : qOf(k).sym+ymEStr(e), " ");
  if (!have) return {sym, sub:null, val:null};
  const sub = qOf(t).sym + " = " + ymRenderForm(form, (k,e)=>{ const s=ymValStr(reg,k,vals[k]); return e===1 ? s : e===0.5 ? "√("+s+")" : "("+s+")"+ymEStr(e); }, " × ");
  let val=form.K; for (const {key,e} of form.parts) val*=Math.pow(vals[key],e);
  return {sym, sub, val};
}

// ── Route finding: every lean chain of formulas from the knowns to the target, shortest first ──
function ymFindRoutes(reg, knownSet, target){
  if (!target || knownSet.has(target)) return [];
  const byQ=new Map();
  for (const f of reg.F) for (const v of f.vars){ if (!byQ.has(v)) byQ.set(v,[]); byQ.get(v).push(f); }
  const isKnown = q => knownSet.has(q) || reg.isConst(q);
  const CAP=30;
  function plans(q, blocked, used, depth){
    if (isKnown(q)) return [[]];
    if (depth>7) return [];
    const res=[];
    for (const f of byQ.get(q)||[]){
      if (used.has(f.id)) continue;
      const others=f.vars.filter(v=>v!==q);
      if (others.some(o=>blocked.has(o))) continue;
      const nb=new Set(blocked); nb.add(q);
      const nu=new Set(used); nu.add(f.id);
      let combos=[[]], ok=true;
      for (const o of others){
        const ps=plans(o, nb, nu, depth+1);
        if (!ps.length){ ok=false; break; }
        const nx=[];
        outer: for (const a of combos) for (const b of ps){ nx.push(a.concat(b)); if (nx.length>=CAP) break outer; }
        combos=nx;
      }
      if (!ok) continue;
      for (const c of combos){
        const byF=new Map(), byT=new Map(), steps=[]; let bad=false;
        for (const s of c){
          if (byF.has(s.f.id)){ if (byF.get(s.f.id)!==s.t){ bad=true; break; } continue; }
          if (byT.has(s.t)){ bad=true; break; }
          byF.set(s.f.id, s.t); byT.set(s.t, s.f.id); steps.push(s);
        }
        if (bad || byF.has(f.id) || byT.has(q)) continue;
        steps.push({f, t:q});
        res.push(steps);
        if (res.length>=CAP) return res;
      }
    }
    return res;
  }
  const all=plans(target, new Set(), new Set(), 0);
  const seen=new Set(), uniq=[];
  for (const r of all){ const sig=r.map(s=>s.f.id+":"+s.t).sort().join("|"); if (!seen.has(sig)){ seen.add(sig); uniq.push({steps:r, sig, set:new Set(r.map(s=>s.f.id+":"+s.t))}); } }
  const lean=uniq.filter(a=>!uniq.some(b=>b!==a && b.set.size<a.set.size && [...b.set].every(x=>a.set.has(x))));
  lean.sort((a,b)=>a.steps.length-b.steps.length);
  return lean.slice(0,12).map(({steps,sig})=>({steps,sig}));
}
const ymRouteSig = steps => steps.map(([f,t])=>f+":"+t).sort().join("|");
// Known values converted to working units, plus every constant.
function ymWorkingVals(reg, knowns){
  const vals={};
  for (const q of reg.Q.values()) if (q.value!=null) vals[q.key]=q.value;
  for (const k of knowns){
    const v=ymParseNum(k.value); if (v==null || isNaN(v)) continue;
    const u=reg.qOf(k.key).units[k.unit] || reg.qOf(k.key).units[0];
    vals[k.key]=v*u[1]+(u[2]||0);
  }
  return vals;
}
function ymRunRoute(reg, route, vals){
  const v={...vals}; const out=[];
  for (const s of route.steps){ const sv=ymStepView(reg, s.f, s.t, v); out.push({...s, ...sv}); if (sv.val!=null && isFinite(sv.val)) v[s.t]=sv.val; }
  return {steps:out, vals:v};
}
function ymAnswerIn(reg, key, base, unitIdx){
  const u=reg.qOf(key).units[unitIdx] || reg.qOf(key).units[0];
  return {v:(base-(u[2]||0))/u[1], u:u[0]};
}
// Quantities that appear in the tree (not constants), alphabetical by name.
function ymQuantityOptions(reg, filter){
  const used=new Set(); for (const f of reg.F) for (const v of f.vars) used.add(v);
  for (const q of reg.Q.values()) if (q.own) used.add(q.key);
  return [...used].filter(k=>!reg.isConst(k) && filter(k)).sort((a,b)=>reg.qOf(a).name.localeCompare(reg.qOf(b).name));
}

// ── Tree layout: built-ins start at fixed homes, then a small spring pass untangles everything ──
let ymCanvasCtx=null;
function ymTextWidth(text, font){
  if (!ymCanvasCtx) ymCanvasCtx=document.createElement("canvas").getContext("2d");
  ymCanvasCtx.font=font; return ymCanvasCtx.measureText(text).width;
}
function ymLayout(reg){
  const F=reg.F;
  const used=new Set(); for (const f of F) for (const v of f.vars) used.add(v);
  for (const q of reg.Q.values()) if (q.own) used.add(q.key);
  const nodes=new Map();
  const add=(id, kind, home, r, extra) => nodes.set(id, {id, kind, x:home[0], y:home[1], hx:home[0], hy:home[1], r, ...extra});
  const qR = key => Math.max(26, ymTextWidth(reg.qOf(key).name.slice(0,20),"10px Georgia")/2+2);
  for (const key of used) if (YM_QHOME[key]) add("q:"+key,"q",YM_QHOME[key],qR(key),{key});
  for (const f of F){ const w=ymTextWidth(f.display,"12px Georgia")+18; if (YM_FHOME[f.id]) add("f:"+f.id,"f",YM_FHOME[f.id],w/2+4,{f,w}); }
  let extraI=0;
  for (const f of F){
    if (nodes.has("f:"+f.id)) continue;
    const near=f.vars.map(v=>nodes.get("q:"+v)).filter(Boolean);
    const home = near.length ? [near.reduce((s,n)=>s+n.hx,0)/near.length + 40, near.reduce((s,n)=>s+n.hy,0)/near.length + 60]
                             : [1260 + (extraI%2)*170, 80 + Math.floor(extraI/2)*170];
    extraI++;
    const w=ymTextWidth(f.display,"12px Georgia")+18;
    add("f:"+f.id,"f",home,w/2+4,{f,w});
    f.vars.forEach((v,i)=>{
      if (nodes.has("q:"+v)) return;
      const a = (i/f.vars.length)*Math.PI*2 + 0.6;
      add("q:"+v,"q",[home[0]+Math.cos(a)*95, home[1]+Math.sin(a)*95],qR(v),{key:v});
    });
  }
  let li=0;
  for (const key of used){ if (!nodes.has("q:"+key)){ add("q:"+key,"q",[60+li*80, 820],28,{key}); li++; } }
  const edges=[];
  for (const f of F) for (const v of f.vars) edges.push({f, v, a:nodes.get("f:"+f.id), b:nodes.get("q:"+v)});
  const arr=[...nodes.values()];
  for (let it=0; it<360; it++){
    for (const e of edges){
      const dx=e.b.x-e.a.x, dy=e.b.y-e.a.y, d=Math.hypot(dx,dy)||1, L=e.a.r+e.b.r+26;
      if (d>L){ const k=(d-L)/d*0.03; e.a.x+=dx*k; e.a.y+=dy*k; e.b.x-=dx*k; e.b.y-=dy*k; }
    }
    for (let i=0;i<arr.length;i++) for (let j=i+1;j<arr.length;j++){
      const a=arr[i], b=arr[j]; let dx=b.x-a.x, dy=b.y-a.y; let d=Math.hypot(dx,dy);
      const min=a.r+b.r+12;
      if (d<min){ if (d<0.01){ dx=1; dy=(i%2?1:-1); d=1.4; } const push=(min-d)/d*0.5; a.x-=dx*push; a.y-=dy*push; b.x+=dx*push; b.y+=dy*push; }
    }
    for (const n of arr){ n.x+=(n.hx-n.x)*0.04; n.y+=(n.hy-n.y)*0.04; }
  }
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for (const n of arr){
    const rx = n.kind==="f" ? n.w/2 : n.r, top = n.kind==="f" ? 14 : 22, bot = n.kind==="f" ? 14 : 40;
    x0=Math.min(x0,n.x-rx); x1=Math.max(x1,n.x+rx); y0=Math.min(y0,n.y-top); y1=Math.max(y1,n.y+bot);
  }
  const pad=24;
  return {nodes:arr, edges, viewBox:`${x0-pad} ${y0-pad} ${x1-x0+pad*2} ${y1-y0+pad*2}`};
}

// ── Small UI pieces ──
const YM = C.pink; // module accent
const ymSelect = {background:C.surface,border:`1px solid ${C.border}`,borderRadius:6,padding:"9px 10px",color:C.text,fontFamily:mono,fontSize:12,width:"100%",minWidth:0};
const ymLinkBtn = {background:"none",border:"none",padding:0,fontFamily:mono,fontSize:10,color:C.muted,textDecoration:"underline",textUnderlineOffset:2};
const ymHint = {fontFamily:mono,fontSize:11,color:C.muted,lineHeight:1.6};
const ymMsgColor = kind => kind==="err"?C.red:kind==="ok"?C.green:C.muted;
// Delete with an inline second click instead of a pop-up; resets after 3 seconds.
function YmConfirmBtn({label="Remove",confirmLabel="Confirm remove",onConfirm}){
  const [armed,setArmed]=useState(false);
  useEffect(()=>{ if(!armed)return; const t=setTimeout(()=>setArmed(false),3000); return()=>clearTimeout(t); },[armed]);
  return <button onClick={()=>{ if(armed){ setArmed(false); onConfirm(); } else setArmed(true); }} style={{...ymLinkBtn,color:armed?C.red:C.muted}}>{armed?confirmLabel:label}</button>;
}
function YmToggle({active,color,onClick,children}){
  return <button onClick={onClick} aria-pressed={active} style={{background:active?color+"1a":C.surface,border:`1px solid ${active?color+"55":C.border}`,color:active?color:C.muted,borderRadius:5,padding:"5px 10px",fontFamily:mono,fontSize:11}}>{children}</button>;
}
function YmChain({reg,steps}){
  return <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:4,fontFamily:mono,fontSize:11}}>
    {steps.map((s,i)=><span key={i} style={{display:"contents"}}>
      {i>0&&<span style={{color:YM}} aria-hidden="true">→</span>}
      <span style={{border:`1px solid ${C.borderHi}`,borderRadius:4,padding:"1px 6px",background:C.panel,color:C.text,whiteSpace:"nowrap"}}>{ymStepView(reg,s.f,s.t,{}).sym}</span>
    </span>)}
  </div>;
}

// The tree itself: quantities are circles, formulas are pills.
function YmGraph({reg,graph,knownKeys,target,routes,sel,mode,onNodeClick}){
  const ks=new Set(knownKeys);
  const onF=new Map(), altF=new Set(), onQ=new Set(), altQ=new Set();
  if (sel) for (const s of sel.steps){ onF.set(s.f.id, s.t); s.f.vars.forEach(v=>onQ.add(v)); }
  for (const r of routes) for (const s of r.steps){ altF.add(s.f.id); s.f.vars.forEach(v=>altQ.add(v)); }
  const dimming=routes.length>0;
  const soft=C.text+"9e";
  return (
    <svg viewBox={graph.viewBox} role="img" aria-label="Tree of formulas linked by shared quantities" style={{display:"block",width:"100%",minWidth:760,height:"auto"}}>
      <g>{graph.edges.map((e,i)=>{
        const on=onF.has(e.f.id), alt=altF.has(e.f.id);
        // inputs flow into the formula, the result flows out of it
        const out=on && onF.get(e.f.id)===e.v;
        const [p,q]=out?[e.a,e.b]:[e.b,e.a];
        return <line key={i} className={on?"ym-flow":undefined} x1={p.x} y1={p.y} x2={q.x} y2={q.y}
          stroke={on?YM:alt?YM+"55":C.borderHi} strokeWidth={on?2.2:1.2} strokeDasharray={on?"7 5":undefined}
          style={{opacity:dimming&&!alt?0.32:1,transition:"opacity 0.2s"}}/>;
      })}</g>
      <g>{graph.nodes.filter(n=>n.kind==="f").map(n=>{
        const on=onF.has(n.f.id), alt=altF.has(n.f.id);
        return <g key={n.id} transform={`translate(${n.x},${n.y})`} style={{opacity:dimming&&!alt?0.32:1,transition:"opacity 0.2s"}}>
          <title>{n.f.name}</title>
          <rect x={-n.w/2} y={-12} width={n.w} height={24} rx={4} fill={C.panel} stroke={on?YM:alt?YM+"55":C.borderHi} strokeDasharray={n.f.custom?"3 2":undefined}/>
          {on&&<rect x={-n.w/2} y={-12} width={n.w} height={24} rx={4} fill={YM+"25"} stroke="none"/>}
          <text textAnchor="middle" dominantBaseline="central" y={0.5} fill={on?C.text:soft} fontFamily={mono} fontSize={12}>{n.f.display}</text>
        </g>;
      })}</g>
      <g>{graph.nodes.filter(n=>n.kind==="q").map(n=>{
        const k=n.key, q=reg.qOf(k), isC=reg.isConst(k), known=ks.has(k), tgt=k===target;
        const on=!known&&!tgt&&onQ.has(k), alt=!known&&!tgt&&!on&&altQ.has(k), dim=dimming&&!known&&!tgt&&!altQ.has(k);
        const col=known?C.green:tgt?C.yellow:on?YM:null;
        const tip=isC ? `${q.name} = ${ymValStr(reg,k,q.value)} (constant)` : `${q.name} — ${mode==="known"?(known?"click to unmark":"click to mark known"):"click to set as wanted"}`;
        return <g key={n.id} transform={`translate(${n.x},${n.y})`} role={isC?undefined:"button"} tabIndex={isC?-1:0} aria-label={q.name+(isC?" (constant)":"")}
          onClick={isC?undefined:()=>onNodeClick(k)}
          onKeyDown={isC?undefined:e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); onNodeClick(k); } }}
          style={{cursor:isC?"default":"pointer",opacity:dim?0.32:1,transition:"opacity 0.2s",outline:"none"}}>
          <title>{tip}</title>
          <circle r={20} fill={isC?C.surface:C.panel} stroke={col||(alt?YM+"55":C.borderHi)} strokeWidth={tgt?2.5:1.5} strokeDasharray={isC?"3 3":undefined}/>
          {col&&<circle r={20} fill={col+"30"} stroke="none"/>}
          <text textAnchor="middle" dominantBaseline="central" y={0.5} fill={known?C.green:tgt?C.yellow:isC?soft:C.text} fontFamily={serif} fontWeight={600} fontSize={15}>{q.sym}</text>
          <text textAnchor="middle" y={34} fill={C.muted} fontFamily={mono} fontSize={10}>{q.name.length>20?q.name.slice(0,19)+"…":q.name}</text>
        </g>;
      })}</g>
    </svg>
  );
}

// "Save route" row under the working; keyed on the route so its default name resets.
function YmSaveRoute({defaultName,onSave}){
  const [name,setName]=useState(defaultName);
  const [msg,setMsg]=useState(null);
  return <div style={{display:"flex",flexDirection:"column",gap:6}}>
    <div style={{display:"flex",gap:8,alignItems:"center"}}>
      <Input value={name} onChange={e=>{setName(e.target.value);setMsg(null);}} placeholder="Name this route" style={{flex:1,minWidth:0,width:"auto",fontSize:12,padding:"8px 11px"}}/>
      <div style={{flexShrink:0}}><Btn onClick={()=>{ onSave((name.trim()||defaultName).slice(0,60)); setMsg({kind:"ok",text:"Saved for everyone."}); }} accent={YM} small>Save route</Btn></div>
    </div>
    {msg&&<div style={{fontFamily:mono,fontSize:11,color:ymMsgColor(msg.kind)}}>{msg.text}</div>}
  </div>;
}

function YmFormulaForm({reg,onAdd}){
  const [name,setName]=useState("");
  const [text,setText]=useState("");
  const [drafts,setDrafts]=useState({}); // names and units for quantity codes the tree doesn't know yet
  const [msg,setMsg]=useState(null);
  let parsed=null, parseErr=null;
  if (text.trim()){ try { parsed=ymParseFormula(text.trim()); } catch(e){ parseErr=e.message; } }
  const fresh=parsed?parsed.vars.filter(v=>!reg.Q.has(v)):[];
  const setDraft=(k,patch)=>setDrafts(p=>({...p,[k]:{name:"",unit:"",...p[k],...patch}}));
  const insertKey=k=>{ setText(t=>t+((t&&!/[\s(]$/.test(t))?" ":"")+k); setMsg(null); };
  const submit=()=>{
    const bad=t=>setMsg({kind:"err",text:t});
    if (!text.trim()) return bad("Type a formula first.");
    if (!parsed) return bad(parseErr);
    if (!name.trim()) return bad("Give the formula a name.");
    const disp=ymDisplayText(text.trim(), reg);
    if (reg.F.some(f=>f.display===disp)) return bad("That formula is already in the tree.");
    for (const k of fresh) if (!(drafts[k]?.name||"").trim()) return bad(`Name the new quantity “${k}”.`);
    onAdd({name:name.trim().slice(0,60), text:text.trim().slice(0,120), fresh:fresh.map(k=>({key:k, name:drafts[k].name.trim().slice(0,40), unit:(drafts[k].unit||"").trim().slice(0,24)}))});
    setName(""); setText(""); setDrafts({}); setMsg({kind:"ok",text:"Added to the tree for everyone."});
  };
  const keys=[...reg.Q.keys()].sort((a,b)=>reg.qOf(a).name.localeCompare(reg.qOf(b).name));
  return <div style={{display:"flex",flexDirection:"column",gap:8}}>
    <div style={{fontFamily:serif,fontSize:15,fontWeight:600,color:C.text}}>Add your own formula</div>
    <Input value={name} onChange={e=>{setName(e.target.value);setMsg(null);}} placeholder="Name, e.g. Dilution" style={{fontSize:12,padding:"8px 11px"}}/>
    <Input value={text} onChange={e=>{setText(e.target.value);setMsg(null);}} placeholder="Formula, e.g. c1 * V1 = c2 * V2" style={{fontSize:12,padding:"8px 11px"}}/>
    <div style={ymHint}>Use * to multiply, / to divide, brackets, and powers like r^2. Type quantities by their code. Tap one to add it:</div>
    <div style={{display:"flex",flexWrap:"wrap",gap:4,maxHeight:110,overflowY:"auto"}}>
      {keys.map(k=><button key={k} onClick={()=>insertKey(k)} title={reg.qOf(k).name} style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:4,padding:"1px 6px",fontFamily:mono,fontSize:11,color:C.muted}}><span style={{color:C.text}}>{k}</span> {reg.qOf(k).name}</button>)}
    </div>
    {parsed&&<div style={{border:`1px dashed ${C.borderHi}`,borderRadius:7,padding:"8px 10px",fontFamily:serif,fontSize:15,color:C.text}}>{ymDisplayText(text.trim(), reg)}</div>}
    {parseErr&&<div style={{fontFamily:mono,fontSize:11,color:C.red}}>{parseErr}</div>}
    {fresh.length>0&&<div style={{display:"flex",flexDirection:"column",gap:6}}>
      <div style={ymHint}>New quantities. Give each a name and the unit you'll work in:</div>
      {fresh.map(k=><div key={k} style={{display:"grid",gridTemplateColumns:"auto minmax(0,1fr) minmax(0,110px)",gap:6,alignItems:"center"}}>
        <span style={{fontFamily:mono,fontSize:12,color:YM}}>{k}</span>
        <Input value={drafts[k]?.name||""} onChange={e=>setDraft(k,{name:e.target.value})} placeholder="Name" style={{fontSize:12,padding:"7px 10px"}}/>
        <Input value={drafts[k]?.unit||""} onChange={e=>setDraft(k,{unit:e.target.value})} placeholder="Unit" style={{fontSize:12,padding:"7px 10px"}}/>
      </div>)}
    </div>}
    <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
      <Btn onClick={submit} accent={YM} small>Add to the tree</Btn>
      {msg&&<span style={{fontFamily:mono,fontSize:11,color:ymMsgColor(msg.kind)}}>{msg.text}</span>}
    </div>
  </div>;
}

function YmQuantityForm({reg,constant,onAdd}){
  const [f,setF]=useState({key:"",sym:"",name:"",unit:"",value:""});
  const [msg,setMsg]=useState(null);
  const set=k=>e=>{ setF(p=>({...p,[k]:e.target.value})); setMsg(null); };
  const submit=()=>{
    const bad=t=>setMsg({kind:"err",text:t});
    const key=f.key.trim();
    if (!/^[A-Za-z][A-Za-z0-9_]{0,15}$/.test(key)) return bad("The code must start with a letter and use only letters, numbers and _ (up to 16).");
    if (reg.Q.has(key)) return bad(`The code “${key}” is already used by ${reg.qOf(key).name}.`);
    if (!f.name.trim()) return bad("Give it a name.");
    const data={key, name:f.name.trim().slice(0,40), unit:f.unit.trim().slice(0,24)};
    if (f.sym.trim()) data.sym=f.sym.trim().slice(0,12);
    if (constant){
      const v=ymParseNum(f.value);
      if (v==null || isNaN(v)) return bad("Enter the constant's value as a number, e.g. 9.81 or 1.602e-19.");
      data.value=v;
    }
    onAdd(data);
    setF({key:"",sym:"",name:"",unit:"",value:""});
    setMsg({kind:"ok",text:`${constant?"Constant":"Variable"} added. Use code “${key}” in formulas.`});
  };
  const fld=(label,k,ph)=><div style={{display:"flex",flexDirection:"column",gap:4,minWidth:0}}>
    <span style={{fontFamily:mono,fontSize:10,color:C.muted,letterSpacing:"0.04em"}}>{label}</span>
    <Input value={f[k]} onChange={set(k)} placeholder={ph} style={{fontSize:12,padding:"8px 11px"}}/>
  </div>;
  return <div style={{display:"flex",flexDirection:"column",gap:8}}>
    <div style={{fontFamily:serif,fontSize:15,fontWeight:600,color:C.text}}>{constant?"Add a constant":"Add a variable"}</div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,150px),1fr))",gap:8}}>
      {fld("Code (what you type in formulas)","key",constant?"g":"V1")}
      {fld("Symbol shown (optional)","sym",constant?"g":"V₁")}
      {fld("Name","name",constant?"Gravitational acceleration":"Initial volume")}
      {fld("Working unit","unit",constant?"m s⁻²":"dm³")}
      {constant&&fld("Value (in that unit)","value","9.81 or 1.602e-19")}
    </div>
    <div style={ymHint}>{constant?"A constant has a fixed value, so every route treats it as already known.":"A variable is a quantity you can enter, find, and use in your own formulas."}</div>
    <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
      <Btn onClick={submit} accent={YM} small>{constant?"Add constant":"Add variable"}</Btn>
      {msg&&<span style={{fontFamily:mono,fontSize:11,color:ymMsgColor(msg.kind)}}>{msg.text}</span>}
    </div>
  </div>;
}

// Hand-built route: pick a formula and what it works out, step by step.
function ymAnalyseRoute(reg, rbSteps){
  const produced=new Set(), starts=[], usedF=new Set(), steps=[];
  for (let i=0;i<rbSteps.length;i++){
    const s=rbSteps[i], f=reg.F.find(x=>x.id===s.fid);
    if (!f || !s.t || !f.vars.includes(s.t)) return {incomplete:true};
    const n="Step "+(i+1);
    if (usedF.has(f.id)) return {error:n+" uses the same formula as an earlier step."};
    if (produced.has(s.t)) return {error:n+" works out "+reg.qOf(s.t).sym+", which an earlier step already gives."};
    if (starts.includes(s.t)) return {error:n+" works out "+reg.qOf(s.t).sym+", but an earlier step needs it as a starting value. Reorder the steps."};
    for (const v of f.vars) if (v!==s.t && !reg.isConst(v) && !produced.has(v) && !starts.includes(v)) starts.push(v);
    usedF.add(f.id); produced.add(s.t); steps.push({f, t:s.t});
  }
  if (!steps.length) return {incomplete:true};
  return {steps, starts, target:steps[steps.length-1].t};
}
function YmRouteBuilder({reg,onSave}){
  const [name,setName]=useState("");
  const [steps,setSteps]=useState([{fid:"",t:""}]);
  const [msg,setMsg]=useState(null);
  const a=ymAnalyseRoute(reg, steps);
  const setStep=(i,patch)=>{ setSteps(p=>p.map((s,j)=>j===i?{...s,...patch}:s)); setMsg(null); };
  const submit=()=>{
    if (a.error || a.incomplete) return setMsg({kind:"err",text:a.error||"Pick a formula and what it works out for every step."});
    const nm=(name.trim() || a.starts.map(k=>reg.qOf(k).sym).join(", ")+" → "+reg.qOf(a.target).sym).slice(0,60);
    onSave({name:nm, target:a.target, knowns:a.starts, steps:a.steps.map(s=>[s.f.id,s.t])});
    setName(""); setSteps([{fid:"",t:""}]); setMsg({kind:"ok",text:"Saved. Load it from Saved routes to use it."});
  };
  return <div style={{display:"flex",flexDirection:"column",gap:8}}>
    <div style={{fontFamily:serif,fontSize:15,fontWeight:600,color:C.text}}>Build a route</div>
    <Input value={name} onChange={e=>setName(e.target.value)} placeholder="Name, e.g. Mass to pH" style={{fontSize:12,padding:"8px 11px"}}/>
    <div style={ymHint}>Add the steps in order. For each one, pick a formula and what it works out. Anything a step needs that no earlier step gives becomes a starting value.</div>
    {steps.map((s,i)=>{
      const f=reg.F.find(x=>x.id===s.fid);
      return <div key={i} style={{display:"grid",gridTemplateColumns:"16px minmax(0,1.4fr) minmax(0,1fr) auto",gap:6,alignItems:"center"}}>
        <span style={{fontFamily:mono,fontSize:11,color:C.muted}}>{i+1}</span>
        <select value={s.fid} onChange={e=>setStep(i,{fid:e.target.value,t:""})} aria-label={`Formula for step ${i+1}`} style={ymSelect}>
          <option value="">Formula…</option>
          {reg.F.map(x=><option key={x.id} value={x.id}>{x.display}  ({x.name})</option>)}
        </select>
        <select value={f&&f.vars.includes(s.t)?s.t:""} disabled={!f} onChange={e=>setStep(i,{t:e.target.value})} aria-label={`What step ${i+1} works out`} style={ymSelect}>
          <option value="">Works out…</option>
          {(f?f.vars.filter(v=>!reg.isConst(v)):[]).map(v=><option key={v} value={v}>{reg.qOf(v).sym} · {reg.qOf(v).name}</option>)}
        </select>
        <button onClick={()=>setSteps(p=>{ const n=p.filter((_,j)=>j!==i); return n.length?n:[{fid:"",t:""}]; })} aria-label={`Remove step ${i+1}`} style={{background:"none",border:"none",color:C.muted,fontSize:15,padding:"0 4px"}}>×</button>
      </div>;
    })}
    <div><button onClick={()=>setSteps(p=>[...p,{fid:"",t:""}])} style={ymLinkBtn}>+ Add a step</button></div>
    {a.error&&<div style={{fontFamily:mono,fontSize:11,color:C.red}}>{a.error}</div>}
    {!a.error&&!a.incomplete&&<div style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:7,padding:"8px 10px",display:"flex",flexDirection:"column",gap:5}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:8,fontFamily:mono,fontSize:10,color:C.muted}}>
        <span>Starts from {a.starts.map(k=>reg.qOf(k).sym).join(", ")||"constants only"}</span>
        <span style={{color:C.yellow}}>finds {reg.qOf(a.target).sym}</span>
      </div>
      <YmChain reg={reg} steps={a.steps}/>
    </div>}
    <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
      <Btn onClick={submit} accent={YM} small>Save route</Btn>
      {msg&&<span style={{fontFamily:mono,fontSize:11,color:ymMsgColor(msg.kind)}}>{msg.text}</span>}
    </div>
  </div>;
}

function YmulaModule({formulas,setFormulas,quantities,setQuantities,savedRoutes,setSavedRoutes,username,isAdmin}){
  const reg=useMemo(()=>ymBuildRegistry(quantities,[...formulas].sort((a,b)=>(a.createdAt||0)-(b.createdAt||0))),[quantities,formulas]);
  const graph=useMemo(()=>ymLayout(reg),[reg]);
  // Example: 1.17 g of NaCl made up to 250 cm³, find the concentration.
  const [knowns,setKnowns]=useState([{key:"m",value:"1.17",unit:0},{key:"M",value:"58.44",unit:0},{key:"V",value:"250",unit:1}]);
  const [target,setTargetState]=useState("c");
  const [targetUnit,setTargetUnit]=useState(0);
  const [example,setExample]=useState(true);
  // A per-device preference: deliberately not a priabora- key, so it isn't synced or backed up.
  const [mode,setModeState]=useState(()=>{ try { return localStorage.getItem("ymula-click-mode")==="target"?"target":"known"; } catch { return "known"; } });
  const [selSig,setSelSig]=useState(null);
  const [pinned,setPinned]=useState(null); // a loaded saved route: always shown, even if the search would skip it
  const [addTab,setAddTab]=useState("formula");
  const rootRef=useRef(); const focusRef=useRef(null);
  const [wide,setWide]=useState(true);
  useEffect(()=>{
    const el=rootRef.current; if(!el||typeof ResizeObserver==="undefined")return;
    const ro=new ResizeObserver(([e])=>setWide(e.contentRect.width>=880));
    ro.observe(el); return()=>ro.disconnect();
  },[]);
  // Focus the value box of a quantity that was just added to "What you know".
  useEffect(()=>{
    if(!focusRef.current)return;
    const el=rootRef.current?.querySelector(`[data-ym-known="${focusRef.current}"] input`);
    focusRef.current=null;
    if(el)el.focus();
  });

  const knownKeys=knowns.map(k=>k.key);
  const knownSig=knownKeys.join(",");
  const routes=useMemo(()=>{
    const ks=new Set(knownSig?knownSig.split(","):[]);
    const rs=ymFindRoutes(reg, ks, target);
    if (pinned && pinned.target===target && !rs.some(r=>r.sig===pinned.sig)){
      const steps=pinned.steps.map(([fid,t])=>({f:reg.F.find(f=>f.id===fid), t}));
      if (steps.length && steps.every(s=>s.f && s.f.vars.includes(s.t))){
        const prod=new Set(); let ok=true;
        for (const s of steps){ for (const v of s.f.vars) if (v!==s.t && !reg.isConst(v) && !prod.has(v) && !ks.has(v)) ok=false; prod.add(s.t); }
        if (ok) rs.unshift({steps, sig:pinned.sig});
      }
    }
    return rs;
  },[reg,knownSig,target,pinned]);
  const suggestions=useMemo(()=>{
    if (!target || routes.length) return [];
    const ks=new Set(knownSig?knownSig.split(","):[]);
    return ymQuantityOptions(reg,k=>!ks.has(k)&&k!==target).filter(k=>{ const s=new Set(ks); s.add(k); return ymFindRoutes(reg,s,target).length>0; }).slice(0,6);
  },[reg,knownSig,target,routes.length]);
  const selIdx=Math.max(0,routes.findIndex(r=>r.sig===selSig));
  const sel=routes[selIdx];
  const vals=ymWorkingVals(reg,knowns);
  const pinnedMissing=pinned && pinned.target===target && !routes.some(r=>r.sig===pinned.sig);

  // ── what you know / want ──
  const setMode=m=>{ setModeState(m); try { localStorage.setItem("ymula-click-mode",m); } catch { /* private browsing: keep it for this visit only */ } };
  const addKnown=key=>{ if(!key)return; setExample(false); setKnowns(p=>p.some(k=>k.key===key)?p:[...p,{key,value:"",unit:0}]); if(target===key)setTargetState(""); focusRef.current=key; };
  const removeKnown=key=>{ setExample(false); setKnowns(p=>p.filter(k=>k.key!==key)); };
  const updateKnown=(key,patch)=>{ setExample(false); setKnowns(p=>p.map(k=>k.key===key?{...k,...patch}:k)); };
  const setTarget=key=>{ setExample(false); setTargetState(key); setTargetUnit(0); setPinned(null); setKnowns(p=>p.filter(k=>k.key!==key)); };
  const nodeClick=key=>{ if(mode==="target"){ setTarget(key); return; } if(knownKeys.includes(key)) removeKnown(key); else addKnown(key); };
  const loadSaved=s=>{
    setExample(false);
    const prev=new Map(knowns.map(k=>[k.key,k]));
    const nk=(s.knowns||[]).map(k=>prev.get(k)||{key:k,value:"",unit:0});
    setKnowns(nk); setTargetState(s.target||""); setTargetUnit(0);
    const sig=ymRouteSig(s.steps||[]);
    setPinned(sig?{sig,steps:s.steps,target:s.target||""}:null); setSelSig(sig||null);
    const first=nk.find(k=>!k.value); if(first) focusRef.current=first.key;
  };

  // ── shared data (locked items: admin only) ──
  const canEdit=item=>!item?.lockedBy||isAdmin;
  const log=(action,label)=>logActivity("ymula",action,label,username);
  const toggleLock=(setter,item,label)=>{ const willLock=!item.lockedBy; setter(p=>p.map(x=>String(x.id)===String(item.id)?{...x,lockedBy:willLock?username:null}:x)); log(willLock?"locked":"unlocked",label); };
  const removeItem=(setter,item,label)=>{ if(!canEdit(item))return; setter(p=>p.filter(x=>String(x.id)!==String(item.id))); log("deleted",label); };
  const renameItem=(setter,item,name,label)=>{ const n=name.trim().slice(0,60); if(!n||n===item.name||!canEdit(item))return; setter(p=>p.map(x=>String(x.id)===String(item.id)?{...x,name:n}:x)); log("edited",`${label} renamed to “${n}”`); };
  const addFormula=({name,text,fresh})=>{
    if (fresh.length) setQuantities(p=>[...p,...fresh.filter(q=>!p.some(x=>String(x.id)===q.key)).map(q=>({id:q.key,...q,createdBy:username||"",lockedBy:null}))]);
    const id=String(Date.now());
    setFormulas(p=>[...p,{id,name,text,createdAt:Date.now(),createdBy:username||"",lockedBy:null}]);
    log("added",`Formula “${name}”: ${text}`);
  };
  const addQuantity=data=>{
    setQuantities(p=>p.some(x=>String(x.id)===data.key)?p:[...p,{id:data.key,...data,createdBy:username||"",lockedBy:null}]);
    log("added",`${data.value!=null?"Constant":"Variable"} ${data.key} (${data.name})`);
  };
  const saveRoute=data=>{
    setSavedRoutes(p=>[{id:String(Date.now()),...data,createdAt:Date.now(),createdBy:username||"",lockedBy:null},...p]);
    log("added",`Route “${data.name}”`);
  };
  const sortedRoutes=[...savedRoutes].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));

  // ── working for the selected route ──
  const used=new Set(); sel?.steps.forEach(s=>s.f.vars.forEach(v=>used.add(v)));
  const convs=knowns.filter(k=>used.has(k.key)&&k.unit>0&&vals[k.key]!=null);
  const run=sel?ymRunRoute(reg,sel,vals):null;
  const missing=[...used].filter(v=>!reg.isConst(v)&&knownKeys.includes(v)&&vals[v]==null);
  const fin=run?.vals[target];
  const routeKnowns=[...used].filter(v=>knownKeys.includes(v));
  const defRouteName=sel?(routeKnowns.map(k=>reg.qOf(k).sym).join(", ")+" → "+reg.qOf(target).sym):"";

  const knownOptions=ymQuantityOptions(reg,k=>!knownKeys.includes(k)&&k!==target);
  const targetOptions=ymQuantityOptions(reg,k=>!knownKeys.includes(k));
  const ownQ=[...reg.Q.values()].filter(q=>q.own).sort((a,b)=>a.name.localeCompare(b.name));
  const empty=t=><div style={{fontFamily:mono,fontSize:12,color:C.muted,lineHeight:1.6}}>{t}</div>;
  const asideLabel=t=><span style={{fontFamily:mono,fontSize:10,color:C.muted,marginLeft:"auto"}}>{t}</span>;
  const panel={padding:14,display:"flex",flexDirection:"column",gap:10,minWidth:0};

  const leftCol=<div style={{display:"flex",flexDirection:"column",gap:12,minWidth:0}}>
    <Card style={panel}>
      <div style={{display:"flex",alignItems:"flex-start"}}><SLabel accent={YM}>What you know</SLabel>{knowns.length>0&&<button onClick={()=>{setKnowns([]);setExample(false);}} style={{...ymLinkBtn,marginLeft:"auto"}}>Clear</button>}</div>
      {knowns.length===0&&empty("Nothing yet. Add a quantity below or click one in the tree.")}
      {knowns.map(k=>{
        const q=reg.qOf(k.key);
        return <div key={k.key} data-ym-known={k.key} style={{border:`1px solid ${C.green}40`,background:C.green+"0a",borderRadius:7,padding:"8px 10px",display:"flex",flexDirection:"column",gap:6}}>
          <div style={{display:"flex",alignItems:"baseline",gap:8}}>
            <span style={{fontFamily:serif,fontWeight:600,fontSize:16,color:C.green}}>{q.sym}</span>
            <span style={{fontFamily:mono,fontSize:11,color:C.muted,flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{q.name}</span>
            <button onClick={()=>removeKnown(k.key)} aria-label={`Remove ${q.name}`} style={{background:"none",border:"none",color:C.muted,fontSize:15,lineHeight:1,padding:"0 2px"}}>×</button>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",gap:6,alignItems:"center"}}>
            <Input value={k.value} onChange={e=>updateKnown(k.key,{value:e.target.value})} placeholder="value, e.g. 2.5 or 6.0e23" style={{fontSize:12,padding:"8px 11px",fontVariantNumeric:"tabular-nums"}}/>
            {q.units.length>1
              ?<select value={k.unit} onChange={e=>updateKnown(k.key,{unit:+e.target.value})} aria-label={`${q.name} unit`} style={{...ymSelect,width:"auto"}}>{q.units.map((u,i)=><option key={i} value={i}>{u[0]}</option>)}</select>
              :<span style={{fontFamily:mono,fontSize:11,color:C.muted,padding:"0 4px"}}>{q.units[0][0]||"no unit"}</span>}
          </div>
        </div>;
      })}
      <select value="" onChange={e=>addKnown(e.target.value)} aria-label="Add a quantity you know" style={ymSelect}>
        <option value="">+ Add a quantity you know…</option>
        {knownOptions.map(key=><option key={key} value={key}>{reg.qOf(key).sym} · {reg.qOf(key).name}</option>)}
      </select>
      {example&&<div style={ymHint}>Example loaded: 1.17 g of NaCl (M = 58.44 g mol⁻¹) made up to 250 cm³.</div>}
    </Card>

    <Card style={panel}>
      <SLabel accent={YM}>What you want</SLabel>
      <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",gap:6}}>
        <select value={target} onChange={e=>setTarget(e.target.value)} aria-label="Quantity you want" style={ymSelect}>
          <option value="">Choose a quantity…</option>
          {targetOptions.map(key=><option key={key} value={key}>{reg.qOf(key).sym} · {reg.qOf(key).name}</option>)}
        </select>
        <select value={targetUnit} onChange={e=>setTargetUnit(+e.target.value)} disabled={!target||reg.qOf(target).units.length<2} aria-label="Unit for the answer" style={{...ymSelect,width:"auto"}}>
          {target?reg.qOf(target).units.map((u,i)=><option key={i} value={i}>{u[0]||"no unit"}</option>):<option value={0}>—</option>}
        </select>
      </div>
    </Card>

    <Card style={panel}>
      <div style={{display:"flex",alignItems:"flex-start"}}><SLabel accent={YM}>Routes</SLabel>{asideLabel(pinnedMissing?"saved route uses a removed formula":routes.length?`${routes.length} ${routes.length===1?"route":"routes"}`:"")}</div>
      {!target&&empty("Pick what you want to find and the routes appear here.")}
      {target&&!routes.length&&<>
        {empty(`No route from what you know to ${reg.qOf(target).name.toLowerCase()} yet.`)}
        {suggestions.length>0&&<>
          <div style={ymHint}>Knowing one of these would open a route:</div>
          <div style={{display:"flex",flexWrap:"wrap",gap:6}}>{suggestions.map(k=><button key={k} onClick={()=>addKnown(k)} style={{background:C.green+"1a",border:`1px solid ${C.green}35`,color:C.green,borderRadius:4,padding:"3px 8px",fontFamily:mono,fontSize:11}}>+ {reg.qOf(k).sym} {reg.qOf(k).name}</button>)}</div>
        </>}
      </>}
      {routes.map((r,i)=>{
        const rr=ymRunRoute(reg,r,vals), f=rr.vals[target];
        let res=""; if (f!=null && isFinite(f)){ const a=ymAnswerIn(reg,target,f,targetUnit); res=ymFmt(a.v)+(a.u?" "+a.u:""); }
        const on=i===selIdx;
        return <button key={r.sig} onClick={()=>setSelSig(r.sig)} aria-pressed={on} style={{textAlign:"left",width:"100%",background:on?YM+"12":C.surface,border:`1px solid ${on?YM+"55":C.border}`,borderRadius:7,padding:"8px 10px",display:"flex",flexDirection:"column",gap:5}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:8,fontFamily:mono,fontSize:10,color:C.muted}}>
            <span><span style={{color:C.text}}>Route {i+1}</span> · {r.steps.length} {r.steps.length===1?"step":"steps"}{pinned&&r.sig===pinned.sig?" · saved":""}</span>
            <span style={{color:C.yellow,fontVariantNumeric:"tabular-nums"}}>{res}</span>
          </div>
          <YmChain reg={reg} steps={r.steps}/>
        </button>;
      })}
    </Card>

    <Card style={panel}>
      <div style={{display:"flex",alignItems:"flex-start"}}><SLabel accent={YM}>Saved routes</SLabel>{asideLabel("shared")}</div>
      {sortedRoutes.length===0&&empty("No saved routes yet. Pick a route, then use Save route under the working.")}
      {sortedRoutes.map(s=>{
        const label=`Route “${s.name}”`;
        return <div key={s.id} style={{border:`1px solid ${C.border}`,borderRadius:7,padding:"8px 10px",background:C.surface,display:"flex",flexDirection:"column",gap:4}}>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <EditableText value={s.name} onSave={v=>renameItem(setSavedRoutes,s,v,label)} readOnly={!canEdit(s)} style={{fontFamily:mono,fontSize:13,color:C.text,flex:1,minWidth:0}}/>
            <LockBadge lockedBy={s.lockedBy} small/>
          </div>
          <div style={{fontFamily:mono,fontSize:10,color:C.muted}}>{(s.knowns||[]).map(k=>reg.qOf(k).sym).join(", ")} → {(s.steps||[]).map(st=>reg.qOf(st[1]).sym).join(" → ")}{s.createdBy?` · ${s.createdBy}`:""}</div>
          <div style={{display:"flex",gap:12,alignItems:"center"}}>
            <button onClick={()=>loadSaved(s)} style={{...ymLinkBtn,color:YM}}>Load</button>
            {isAdmin&&<button onClick={()=>toggleLock(setSavedRoutes,s,label)} style={ymLinkBtn}>{s.lockedBy?"Unlock":"Lock"}</button>}
            {canEdit(s)&&<YmConfirmBtn label="Delete" confirmLabel="Confirm delete" onConfirm={()=>removeItem(setSavedRoutes,s,label)}/>}
          </div>
        </div>;
      })}
    </Card>
  </div>;

  const treeCard=<Card style={panel}>
      <div style={{display:"flex",flexWrap:"wrap",justifyContent:"space-between",alignItems:"center",gap:10}}>
        <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:6,fontFamily:mono,fontSize:11,color:C.muted}}>
          <span>Click a quantity to</span>
          <YmToggle active={mode==="known"} color={C.green} onClick={()=>setMode("known")}>mark it known</YmToggle>
          <YmToggle active={mode==="target"} color={C.yellow} onClick={()=>setMode("target")}>set it as wanted</YmToggle>
        </div>
        <div aria-hidden="true" style={{display:"flex",flexWrap:"wrap",gap:12,fontFamily:mono,fontSize:10,color:C.muted}}>
          {[["Known",C.green,"solid"],["Wanted",C.yellow,"solid"],["Route",YM,"solid"],["Constant",C.muted,"dashed"]].map(([l,c,bs])=><span key={l} style={{display:"inline-flex",alignItems:"center",gap:5,color:c}}><span style={{width:9,height:9,borderRadius:"50%",border:`1.5px ${bs} ${c}`,display:"inline-block"}}/>{l}</span>)}
        </div>
      </div>
      <div style={{overflowX:"auto",borderRadius:8,background:C.surface,border:`1px solid ${C.border}`}}>
        <YmGraph reg={reg} graph={graph} knownKeys={knownKeys} target={target} routes={routes} sel={sel} mode={mode} onNodeClick={nodeClick}/>
      </div>
    </Card>;

  const mainCol=<div style={{display:"flex",flexDirection:"column",gap:12,minWidth:0}}>
    <Card style={panel}>
      <div style={{display:"flex",alignItems:"flex-start"}}><SLabel accent={YM}>Working</SLabel>{asideLabel("answers to 4 significant figures")}</div>
      {!sel&&empty(target?"When a route exists, its working shows here step by step.":"Choose what you want to find to see the working.")}
      {sel&&<>
        {convs.length>0&&<div style={{borderLeft:`2px solid ${C.borderHi}`,padding:"2px 0 2px 12px",display:"flex",flexDirection:"column",gap:3}}>
          <div style={{fontFamily:mono,fontSize:10,letterSpacing:"0.1em",textTransform:"uppercase",color:C.muted}}>Convert to working units</div>
          {convs.map(k=>{ const q=reg.qOf(k.key), u=q.units[k.unit]; return <div key={k.key} style={{fontFamily:mono,fontSize:12,color:C.text,fontVariantNumeric:"tabular-nums"}}>{q.sym} = {k.value} {u[0]} = {ymValStr(reg,k.key,vals[k.key])}</div>; })}
        </div>}
        {run.steps.map((s,i)=><div key={i} style={{borderLeft:`2px solid ${YM}73`,padding:"2px 0 2px 12px",display:"flex",flexDirection:"column",gap:3}}>
          <div style={{fontFamily:mono,fontSize:10,letterSpacing:"0.1em",textTransform:"uppercase",color:C.muted}}>Step {i+1} · {s.f.name}</div>
          <div style={{fontFamily:serif,fontSize:17,fontWeight:600,color:C.text}}>{s.sym}</div>
          {s.sub&&<>
            <div style={{fontFamily:mono,fontSize:12,color:C.text+"9e",fontVariantNumeric:"tabular-nums"}}>{s.sub}</div>
            <div style={{fontFamily:mono,fontSize:12,color:YM,fontVariantNumeric:"tabular-nums"}}>{reg.qOf(s.t).sym} = {ymValStr(reg,s.t,s.val)}</div>
          </>}
        </div>)}
        {fin!=null&&isFinite(fin)
          ?(()=>{ const a=ymAnswerIn(reg,target,fin,targetUnit); return <div style={{display:"flex",flexWrap:"wrap",alignItems:"baseline",gap:10,border:`1px solid ${C.yellow}55`,background:C.yellow+"12",borderRadius:8,padding:"10px 14px"}}>
              <span style={{fontFamily:mono,fontSize:10,letterSpacing:"0.1em",textTransform:"uppercase",color:C.yellow}}>Answer</span>
              <span style={{fontFamily:serif,fontSize:22,fontWeight:600,color:C.yellow,fontVariantNumeric:"tabular-nums"}}>{reg.qOf(target).sym} = {ymFmt(a.v)}{a.u?" "+a.u:""}</span>
            </div>; })()
          :missing.length>0
            ?<div style={ymHint}>Enter a value for {missing.map(v=>reg.qOf(v).sym).join(", ")} to get a number.</div>
            :fin!=null&&<div style={{fontFamily:mono,fontSize:11,color:C.red}}>These values don't give a real answer. Check for zeros or negative numbers.</div>}
        <YmSaveRoute key={sel.sig+"|"+target} defaultName={defRouteName} onSave={name=>saveRoute({name,target,knowns:routeKnowns,steps:sel.steps.map(s=>[s.f.id,s.t])})}/>
      </>}
    </Card>
  </div>;

  return (
    <div ref={rootRef} style={{height:"100%",overflowY:"auto",paddingBottom:8}}>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        {treeCard}
        <div style={{display:"grid",gridTemplateColumns:wide?"minmax(0,340px) minmax(0,1fr)":"minmax(0,1fr)",gap:12,alignItems:"start"}}>
          {leftCol}{mainCol}
        </div>

        <Card style={panel}>
          <div style={{display:"flex",alignItems:"flex-start"}}><SLabel accent={YM}>Formulas</SLabel>{asideLabel("your own ones are shared with everyone")}</div>
          <div style={{display:"grid",gridTemplateColumns:wide?"minmax(0,1.2fr) minmax(0,1fr)":"minmax(0,1fr)",gap:20}}>
            <div style={{display:"flex",flexDirection:"column",gap:10,minWidth:0}}>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(210px,1fr))",gap:8,alignContent:"start"}}>
                {reg.F.map(f=>{
                  const item=f.item, label=`Formula “${f.name}”`;
                  return <div key={f.id} style={{border:`1px solid ${C.border}`,borderRadius:7,padding:"8px 10px",background:C.surface,display:"flex",flexDirection:"column",gap:4,minWidth:0}}>
                    <div style={{fontFamily:serif,fontWeight:600,fontSize:15,color:C.text}}>{f.display}</div>
                    {item
                      ?<EditableText value={f.name} onSave={v=>renameItem(setFormulas,item,v,label)} readOnly={!canEdit(item)} style={{fontFamily:mono,fontSize:11,color:C.muted}}/>
                      :<div style={{fontFamily:mono,fontSize:11,color:C.muted}}>{f.name}</div>}
                    <div style={{display:"flex",flexWrap:"wrap",gap:8,alignItems:"center"}}>
                      {item?<Pill label="shared" color={YM} small/>:<Pill label="built-in" color={C.muted} small/>}
                      {item&&<LockBadge lockedBy={item.lockedBy} small/>}
                      {item?.createdBy&&<span style={{fontFamily:mono,fontSize:10,color:C.muted}}>{item.createdBy}</span>}
                      <span style={{flex:1}}/>
                      {item&&isAdmin&&<button onClick={()=>toggleLock(setFormulas,item,label)} style={ymLinkBtn}>{item.lockedBy?"Unlock":"Lock"}</button>}
                      {item&&canEdit(item)&&<YmConfirmBtn onConfirm={()=>removeItem(setFormulas,item,label)}/>}
                    </div>
                  </div>;
                })}
              </div>
              <div style={{fontFamily:mono,fontSize:10,letterSpacing:"0.1em",textTransform:"uppercase",color:C.muted,marginTop:6}}>Your variables and constants</div>
              {ownQ.length===0&&empty("None yet. Use the Variable or Constant tab to add one.")}
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(210px,1fr))",gap:8}}>
                {ownQ.map(q=>{
                  const item=q.item, isC=q.value!=null, label=`${isC?"Constant":"Variable"} ${q.key} (${q.name})`;
                  const usedBy=reg.F.filter(f=>f.vars.includes(q.key)).length;
                  const unit=q.units[0][0];
                  return <div key={q.key} style={{border:`1px solid ${C.border}`,borderRadius:7,padding:"8px 10px",background:C.surface,display:"flex",flexDirection:"column",gap:4,minWidth:0}}>
                    <div style={{fontFamily:serif,fontWeight:600,fontSize:15,color:C.text}}>{isC?`${q.sym} = ${ymFmt(q.value)}${unit?" "+unit:""}`:`${q.sym}${unit?" ("+unit+")":""}`}</div>
                    <div style={{fontFamily:mono,fontSize:11,color:C.muted}}>{q.name} · code {q.key}</div>
                    <div style={{display:"flex",flexWrap:"wrap",gap:8,alignItems:"center"}}>
                      <Pill label={isC?"constant":"variable"} color={isC?C.orange:C.muted} small/>
                      <LockBadge lockedBy={item.lockedBy} small/>
                      <span style={{flex:1}}/>
                      {isAdmin&&<button onClick={()=>toggleLock(setQuantities,item,label)} style={ymLinkBtn}>{item.lockedBy?"Unlock":"Lock"}</button>}
                      {usedBy>0
                        ?<span title="Remove the formulas that use it first" style={{fontFamily:mono,fontSize:10,color:C.muted}}>in {usedBy} {usedBy===1?"formula":"formulas"}</span>
                        :canEdit(item)&&<YmConfirmBtn onConfirm={()=>removeItem(setQuantities,item,label)}/>}
                    </div>
                  </div>;
                })}
              </div>
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:10,minWidth:0}}>
              <div role="tablist" aria-label="What to add" style={{display:"flex",flexWrap:"wrap",gap:6}}>
                {[["formula","Formula"],["variable","Variable"],["constant","Constant"],["route","Route"]].map(([id,l])=><YmToggle key={id} active={addTab===id} color={YM} onClick={()=>setAddTab(id)}>{l}</YmToggle>)}
              </div>
              {addTab==="formula"&&<YmFormulaForm reg={reg} onAdd={addFormula}/>}
              {addTab==="variable"&&<YmQuantityForm key="v" reg={reg} constant={false} onAdd={addQuantity}/>}
              {addTab==="constant"&&<YmQuantityForm key="c" reg={reg} constant onAdd={addQuantity}/>}
              {addTab==="route"&&<YmRouteBuilder reg={reg} onSave={saveRoute}/>}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// ROOT APP
// ═══════════════════════════════════════════════════════════════════════════════
export default function App() {
  const [loginName,setUsername]=useUsername();
  const isAdmin = !!loginName && normName(loginName)===ADMIN_LOGIN;
  // The admin's display name is reserved, so a stored "marcus brody" (e.g. from
  // before the login changed) goes back to the name prompt instead of posing as admin.
  const nameReserved = !!loginName && !isAdmin && normName(loginName)===ADMIN_DISPLAY;
  const username = isAdmin ? ADMIN_DISPLAY : nameReserved ? "" : loginName;
  const [tab,setTab]=useState("table");
  const [sidebarOpen,setSidebarOpen]=useState(false);
  const isMobile=useIsMobile();

  // The one copy of each collection — every module gets these as props, so an edit
  // anywhere shows up everywhere (two owners of the same data drift apart).
  const [dbEntries,setDbEntries]=useCloudCollection("db",SEED_DB);
  const [reports,setReports]=useCloudCollection("reports",SEED_REPORTS);
  const [nbNotes,setNbNotes]=useCloudCollection("notes",SEED_NOTES);
  const [spectraResults,setSpectraResults]=useCloudCollection("spectra-meta",[]);
  const [resources,setResources]=useCloudCollection("resources",[]);
  const [ymFormulas,setYmFormulas]=useYmulaCollection("formula");
  const [ymQuantities,setYmQuantities]=useYmulaCollection("quantity");
  const [ymRoutes,setYmRoutes]=useYmulaCollection("route");
  const addDbEntry=useCallback(e=>{setDbEntries(p=>[e,...p]);logActivity("db","added",e.name,username);},[setDbEntries,username]);
  const [annotations,addAnnotation,removeAnnotation]=useAnnotations();
  const [elemAliases,setElemAliases]=useLS("priabora-elem-aliases",{});
  const [elemLinks,setElemLinks]=useLS("priabora-elem-links",{});
  const [navTarget,setNavTarget]=useState(null); // {tab, id} — set when navigating to a specific linked entry
  const counts={table:0,db:dbEntries.length,spectrum:0,reports:reports.length,notebook:nbNotes.length,resources:resources.length,ymula:ymFormulas.length};

  const handleNavigate=useCallback((targetTab,entry)=>{ setTab(targetTab); setNavTarget(entry?{tab:targetTab,id:entry.id}:null); },[]);

  // Admin change log: on load, if the current user is the admin, check for any
  // add/edit/delete/lock activity since their last visit and pop it up.
  const [changeLog,setChangeLog]=useState(null);
  const [adminWelcome,setAdminWelcome]=useState(false); // one-off message after typing ADMIN_LOGIN
  useEffect(()=>{
    if(!isAdmin)return;
    let cancelled=false;
    (async()=>{
      const lastSeen=await getAdminLastSeen();
      const fresh=await fetchNewActivity(lastSeen);
      if(!cancelled&&fresh.length>0)setChangeLog(fresh);
    })();
    return()=>{cancelled=true;};
  },[isAdmin]);
  const closeChangeLog=()=>{ setChangeLog(null); setAdminLastSeen(new Date().toISOString()); };

  const currentLabel = NAV.find(n=>n.id===tab);
  const switchUser=()=>{ if(window.confirm("Switch to a different name on this browser?")) setUsername(""); };

  // All hooks above must run every render regardless of login state, so the
  // gate check itself happens down here, right before the real UI renders.
  if(!username) return <NameGate onSubmit={name=>{setUsername(name);if(normName(name)===ADMIN_LOGIN)setAdminWelcome(true);}}/>;

  return (
    <ElementsContext.Provider value={{aliases:elemAliases,setAliases:setElemAliases,links:elemLinks,setLinks:setElemLinks}}>
    <div style={{display:"flex",flexDirection:"column",height:"100vh",background:C.bg,color:C.text,overflow:"hidden",position:"relative"}}>
      <GlobalStyles/>
      {changeLog&&changeLog.length>0&&<AdminChangeLogModal activities={changeLog} onClose={closeChangeLog}/>}
      {adminWelcome&&<div className="fade-in" style={{position:"fixed",inset:0,background:"#000000bb",zIndex:310,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
        <Card style={{padding:22,maxWidth:380,width:"100%",borderRadius:12,display:"flex",flexDirection:"column",gap:14}}>
          <SLabel accent={C.orange}>Admin</SLabel>
          <p style={{fontFamily:mono,fontSize:13,color:C.text,lineHeight:1.8,whiteSpace:"pre-wrap"}}>{ADMIN_WELCOME}</p>
          <Btn onClick={()=>setAdminWelcome(false)} accent={C.orange}>Got it</Btn>
        </Card>
      </div>}

      {/* Top bar */}
      <div style={{borderBottom:`1px solid ${C.border}`,padding:"0 16px",display:"flex",alignItems:"center",height:50,background:C.surface,flexShrink:0,zIndex:50}}>
        {isMobile?(
          <button onClick={()=>setSidebarOpen(true)} style={{background:"none",border:"none",color:C.muted,fontSize:22,padding:"0 8px 0 0",lineHeight:1}}>☰</button>
        ):null}
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <span style={{fontFamily:serif,fontSize:18,fontWeight:700,color:C.text}}>Pria<span style={{color:C.orange}}>bora</span></span>
          {isMobile&&<><span style={{color:C.faint,margin:"0 4px"}}>·</span><span style={{fontFamily:mono,fontSize:11,color:C.orange}}>{currentLabel?.icon}</span><TwoToneTitle text={moduleTitle(currentLabel?.label)} style={{fontFamily:mono,fontSize:11,marginLeft:4}}/></>}
        </div>
        {!isMobile&&(
          <div style={{display:"flex",alignItems:"center",gap:8,marginLeft:16}}>
            <span style={{fontFamily:mono,fontSize:12,color:C.orange}}>{currentLabel?.icon}</span>
            <TwoToneTitle text={moduleTitle(currentLabel?.label)} style={{fontFamily:serif,fontSize:14,fontWeight:600}}/>
          </div>
        )}
        <div style={{marginLeft:"auto"}}>
          <SaveIndicator/>
        </div>
      </div>

      {/* Body */}
      <div style={{flex:1,display:"flex",overflow:"hidden",position:"relative"}}>
        {/* Desktop sidebar */}
        {!isMobile&&<Sidebar tab={tab} setTab={setTab} counts={counts} open={false} onClose={()=>{}} isMobile={false} username={username} isAdmin={isAdmin} onSwitchUser={switchUser} dbEntries={dbEntries} reports={reports} notes={nbNotes} onNavigate={handleNavigate}/>}

        {/* Mobile drawer */}
        {isMobile&&<Sidebar tab={tab} setTab={setTab} counts={counts} open={sidebarOpen} onClose={()=>setSidebarOpen(false)} isMobile={true} username={username} isAdmin={isAdmin} onSwitchUser={switchUser} dbEntries={dbEntries} reports={reports} notes={nbNotes} onNavigate={handleNavigate}/>}

        {/* Page content */}
        <div style={{flex:1,overflow:"hidden",padding:isMobile?"14px 14px 80px":"20px 24px",position:"relative"}}>
          {tab==="table"   &&<PeriodicTableModule dbEntries={dbEntries} reports={reports} notes={nbNotes} onNavigate={handleNavigate} openElementN={navTarget?.tab==="table"?navTarget.id:null} onOpened={()=>setNavTarget(null)} username={username}/>}
          {tab==="db"      &&<DatabaseModule entries={dbEntries} setEntries={setDbEntries} openId={navTarget?.tab==="db"?navTarget.id:null} onOpened={()=>setNavTarget(null)} onNavigate={handleNavigate} reports={reports} notes={nbNotes} username={username} isAdmin={isAdmin} annotations={annotations} onAddAnnotation={addAnnotation} onRemoveAnnotation={removeAnnotation}/>}
          {tab==="spectrum"&&<SpectrumModule onSaveToDb={addDbEntry} setSpectraResults={setSpectraResults} dbEntries={dbEntries} reports={reports} setReports={setReports}/>}
          {tab==="reports" &&<LabReportsModule dbEntries={dbEntries} reports={reports} setReports={setReports} spectraResults={spectraResults} openId={navTarget?.tab==="reports"?navTarget.id:null} onOpened={()=>setNavTarget(null)} onNavigate={handleNavigate} notes={nbNotes} username={username} isAdmin={isAdmin} annotations={annotations} onAddAnnotation={addAnnotation} onRemoveAnnotation={removeAnnotation}/>}
          {tab==="ymula"   &&<YmulaModule formulas={ymFormulas} setFormulas={setYmFormulas} quantities={ymQuantities} setQuantities={setYmQuantities} savedRoutes={ymRoutes} setSavedRoutes={setYmRoutes} username={username} isAdmin={isAdmin}/>}
          {tab==="resources"&&<ResourcesModule sections={resources} setSections={setResources} username={username} isAdmin={isAdmin}/>}
          {tab==="notebook"&&<NotebookModule notes={nbNotes} setNotes={setNbNotes} openId={navTarget?.tab==="notebook"?navTarget.id:null} onOpened={()=>setNavTarget(null)} onNavigate={handleNavigate} dbEntries={dbEntries} reports={reports} username={username} isAdmin={isAdmin} annotations={annotations} onAddAnnotation={addAnnotation} onRemoveAnnotation={removeAnnotation}/>}
        </div>
      </div>

      {/* Mobile bottom tab bar */}
      {isMobile&&<BottomTabBar tab={tab} setTab={setTab} counts={counts}/>}
    </div>
    </ElementsContext.Provider>
  );
}