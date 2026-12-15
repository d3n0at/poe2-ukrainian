// Decides which string values are actually user-facing TEXT vs. internal data.
// Translating keys or asset references would corrupt the game, so we exclude:
//   - the "Id" column (unique lookup key in every table)
//   - values that look like file/metadata paths or asset references
//   - [DNT]-marked and empty strings
const SKIP_COLUMNS = new Set(['Id']);

// Columns whose string is an ENGINE OBJECT-CLASS IDENTIFIER, not display text.
// The Characters table's Name/BaseClass double as the class registered for player
// characters AND for rogue-exile monsters: Metadata/Monsters/RogueExiles/StrDex/
// ExileMercenary1 declares its class as "Mercenary" (= Characters.Name). Translating
// it ("Mercenary" -> "Najemnik") deregisters the class, so the monster crashes the
// client on spawn ("Invalid class: Mercenary"). Keyed by "Table.Column" because the
// same words are legitimate DISPLAY text in other tables (AchievementItems.Name,
// NPCPortraits.Name) which we still want translated.
const SKIP_TABLE_COLUMNS = new Set([
  // PoE2 1.0 (11.12.2026): key_columns_scan — ключ анімації монстра
  'MonsterVarieties.Stance', 'Achievements.', 'PassiveSkills.',  // безіменні колонки 1.0 (ID, службові підказки)
  // PoE2 1.0 (11.12.2026, Antigravity): службові/биті колонки
  'Ascendancy.CoordinateRect', 'Ascendancy.RGBFlavourTextColour', 'Colours.Item', 'Colours.RgbCode', 'GroundEffects.EndEffect', 'MonsterAggroAudio.Audio', 'MysteryBoxes.BoxId', 'MysteryBoxes.BundleId', 'MysteryBoxes.Logo', 'PassiveSkills.AtlasNodeGroup', 'ShopItemRecommendation.Mtx', 'SingleGroundLaser.', 'TryTheNewLeagueVersions.Logo', 
  'Characters.Name', 'Characters.BaseClass',
  // Druid shapeshift: pose and form names are matched by the engine; translated -> T-pose, bear form crashes (17.09.2026)
  'ShapeShiftTransformData.Pose', 'ShapeShiftForms.Name',
  // trade whisper templates: trade sites and tools parse these messages in English
  'PlayerTradeWhisperFormats.Whisper',
  // engine keys: columns GGG left in English in official Russian+German data (key_columns_scan.mjs, 17.09.2026)
  'ActiveSkills.WebsiteDescription', 'ActiveSkills.GrantedEffect', 'AlternateTreeVersions.ConquerorType',
  'AtlasMemoryLine.League', 'AtlasMemoryLine.League2', 'BreachElement.Element', 'BuffDefinitions.Implementation',
  'BYOCrafting.ActionRuthless', 'CharacterPanelDescriptionModes.', 'Characters.Attr',
  'CharacterStartStates.Description', 'ChatIcons.Icon', 'CraftingItemClassCategories.',
  'DamageCalculationTypes.Text', 'ExpandingPulse.StringId', 'Expedition2RunesWeights.TableComments',
  'ExpeditionDeals.Arguments', 'Flasks.Name', 'GamepadType.Console', 'GemEffects.SupportName',
  'HarvestCraftOptions.Parameters', 'HeistNPCs.Name', 'HideoutRarity.Text', 'ItemNoteCode.Code',
  'ItemVisualHeldBodyModel.WitchBone', 'LeagueInfo.PanelId', 'MapCompletionAchievements.', 'MeleeTrails.EPKFile1',
  'MicrotransactionRarityDisplay.Rarity', 'MiniQuestStates.', 'ModType.Name', 'MouseCursorSizeSettings.Size',
  'Music.BankFile', 'NPCPortraits.Name', 'NPCTalkMobileGroup.Text', 
  'PassiveTreeExpansionJewelSizes.Name', 'StashType.Id2', 'StatDescriptionFunctions.TranslationId',
  'TalkingPetAudioEvents.Event', 'TryTheNewLeagueVersions.League', 'UniqueMagesLegacy.Name',
]);

// Columns we intentionally keep in the ENGLISH SOURCE for a DISPLAY reason (not a
// crash guard like the set above). These are the columns the engine composes item
// TITLES from — keeping them English gives fully English item names, which:
//   (1) FIT the fixed-width tooltip header banner art. Polish names run ~65% wider
//       than English (2,668 of 4,609 base names land in the overflow zone) and spill
//       past the banner, dropping the decorated frame to a plain box — a long rare
//       like "Zwłoki Chwyt Nitowane Rękawiczki" loses its frame; a short one keeps it.
//   (2) MATCH the trade/market site + wiki, which only search English names.
// Sources, located via test/find-text.mjs against the pristine English tables:
//   BaseItemTypes.Name   base type             ("Riveted Mitts")
//   Mods.Name            magic/rare affix word  ("Cobalt", "of the Wind")
//   Words.Text/.Text2    rare-name fragments + UNIQUE names ("Goldrim", "Tabula Rasa")
// Note: Words + Mods are shared with monster naming, so rare/magic MONSTER names go
// English too. Everything else — stat lines, skills, UI, quests, dialogue — stays
// translated. Class names (ItemClasses.Name) were Polish upstream, but we keep them
// English as well (see the entry below), so an English loot filter matches as-is:
// `BaseType`, `Class` and `HasExplicitMod` values all stay in the source language.
const KEEP_SOURCE_TABLE_COLUMNS = new Set([
  'BaseItemTypes.Name',
  'Mods.Name',
  'Words.Text', 'Words.Text2',
  // ItemClasses.Name — ПОТРІБНО англійською для фільтрів здобичі (рішення Дена, 23.09.2026).
  // Рушій звіряє `Class "Body Armours"` з завантаженою назвою класу, тож із перекладеним
  // класом кожне правило Class у фільтрах FilterBlade/NeverSink переставало спрацьовувати —
  // а це хребет будь-якого фільтра. Назви основ і афіксів і так англійські (див. вище),
  // тож із цим рядком англійський фільтр працює без жодної конвертації.
  'ItemClasses.Name',
]);

// Whole tables that contain NO player-facing display text — only engine identifiers,
// asset names, and markup the engine matches VERBATIM. ItemFrameType is the item-
// tooltip frame config: its Header*/HardmodeHeader* columns hold the NAME of the
// header-banner art per rarity ("ItemsHeaderMagic", "ItemsHeaderUniqueSingleLine", …).
// Those are bare CamelCase identifiers with no slash/extension, so looksLikeReference()
// and looksLikeIdentifier() both miss them and they got translated to Polish — the
// engine then can't resolve the banner art and falls back to a plain box (the "broken
// frame" on item hover tooltips). Nothing here is shown to players, so skip the table.
const SKIP_TABLES = new Set([
  'ItemFrameType',
]);

// Asset/extension references that appear as string fields but are not text.
// Trailing \s* tolerates a stray trailing space (some video URLs have one).
const ASSET_EXT = /\.(dds|ao|aoc|aco|epk|otc|tgt|amd|fmt|mat|sm|smd|tsi|tdt|dgr|ddt|gft|env|ecf|atlas|json|txt|csd|mtd|arm|cht|red|clt|otr|tmd|fxgraph|pet|mtp|srt|bk2|ogg|wav|mp3|avi|act|trl|psg|hlsl)\s*$/i;
// Engine asset markers appearing ANYWHERE (after start or a delimiter): real
// display text never contains "Metadata/", "event:/", ".epk", etc. This also
// catches values with a leading newline ("\r\nMetadata/..") or embedded refs.
const ASSET_MARKER = /(^|[\s"'([{>])(Art|Metadata|Audio|Sound|SoundEffects|Shaders|Models|Textures|Movies|Terrain)[\/\\]/i;
const FMOD_OR_URL = /\b(event:[\/\\])|https?:\/\//i;

export function looksLikeReference(s) {
  if (FMOD_OR_URL.test(s)) return true;                // URLs, FMOD "event:/" audio
  if (ASSET_MARKER.test(s)) return true;               // Art/.. , Metadata/.. anywhere
  if (ASSET_EXT.test(s.trim())) return true;           // ends in an asset extension
  if (/[\/\\]/.test(s.trim()) && !/\s/.test(s.trim())) return true; // bare slash token
  return false;
}

// Columns that hold code/data, never display text (matched case-insensitively).
// `script(?!ion)` skips genuine script columns (Script, Script1, ScriptArgs,
// AiScript, …) while still translating *Description columns — "deScRiPTion"
// contains the substring "script", and a bare `script` term silently skipped
// every Description/ShortDescription/StatDescription column (all the skill,
// buff and passive bonus text), leaving it untranslated in-game.
const SKIP_COLUMN_RE = /script(?!ion)|^id$|path|filename|directory|reference|expression|command/i;

// Executable game scripts (e.g. MonsterSpawners.Script1): method calls, statement
// separators, blocks, and PoE script builtins. Translating these mangles object
// paths, decimal points (0.05 -> 0,05), quotes, and keywords -> crashes.
const SCRIPT_BUILTINS = /\b(DoAction|FindClosestObject|SetStateTo|MakeVariableSerialised|AddEffectPack|IfVariety|SetMonsterBehaviour|FindRandomLocationNearLocation|GetLocation|RotateLocation|MakeVariable|SetVariable|GetVariable|SpawnMonster|CreateObject)\b/;
export function looksLikeScript(s) {
  if (/[A-Za-z_]\w*\.[A-Za-z_]\w*\s*\(/.test(s)) return true; // obj.method(
  if (/[A-Za-z_]\w*\([^)]*\)\s*[;{]/.test(s)) return true;     // call(...) ; or {
  if (SCRIPT_BUILTINS.test(s)) return true;
  return false;
}

// Internal identifiers / value-transform function names that the engine matches
// VERBATIM: stat-description functions (negate, divide_by_one_hundred, ...), stat
// and buff keys (fire_exposure, anger, soul_link_source, ...). Translating any of
// these corrupts stat_descriptions parsing and crashes the client. They are always
// snake_case or a single all-lowercase token, never user-facing display text.
const IDENTIFIER_RE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
export function looksLikeIdentifier(s) {
  return IDENTIFIER_RE.test(s);
}

// Колонки без назви в схемі (`_c<номер>`, див. datWriter): перекладаємо ЛИШЕ ті, які перекладає офіційна
// німецька/російська локалізація (unnamed_scan, 13.12.2026). Решта безіменних — можливі ключі рушія, не чіпаємо.
// EndgamePlayerHideoutRewards._c4 («20x Glassblower's Bauble» → «20x Бульбашка склодува») перекладалась і до 13.12 — лишаємо як було.
// Перевіряти після кожного оновлення гри: release/unnamed_columns_scan.mjs.
export const UNNAMED_OK = new Set([
  'Achievements._c18',
  'EndgamePlayerHideoutRewards._c4',
  'Acts._c17',
  'ClientStrings._c6',
  'ConquerorsCommanders._c1',
  'ConquerorsCommanders._c2',
  'ConquerorsCommanders._c9',
  'ConquerorsCurrencyTypes._c9',
  'ConquerorsFactions._c4',
  'ConquerorsFactions._c6',
  'ConquerorsNotifications._c3',
  'ConquerorsNotifications._c4',
  'ConquerorsTownResources._c6',
  'ConquerorsTroopResistances._c2',
  'CosmeticsPanelTab._c2',
  'EndgameMaps._c25',
  'GamepadButton._c1',
  'GamepadButton._c3',
  'GamepadButton._c4',
  'GamepadButton._c5',
  'KeywordPopups._c4',
  'MapPins._c15',
  'MicrotransactionSlotAdditionalDefaultOptions._c2',
  'MobileSkillGemLayout._c6',
  'MobileSkillGemLayout._c7',
  'MtxTypes._c22',
  'MtxTypes._c24',
  'MtxTypes._c25',
  'MtxTypes._c6',
  'NPCs._c19',
  'Notifications._c4',
  'PassiveSkillQuestStaticRewards._c2',
  'PassiveSkillQuestStaticRewards._c4',
  'Races._c2',
  'SkillGemsForUniqueStat._c3',
  'WorldPopupIconTypes._c8',
]);

// Справжній текст, який хибно ловлять looksLikeReference ("Audio/Visual") чи looksLikeScript ("x(Marker){1}").
// Знайдено 13.12.2026 (scratch/false_skip.mjs: відкинуті речення, які перекладає офіційна RU/DE).
export const FORCE_TEXT = new Set([
  "Enable Audio/Visual feedback that plays if your character's health drops too low.",
  'Use {0}x(CurrencyIconMarkerDontTranslate){1} to purchase {2}?',
  'Use {0}x(CurrencyIconMarkerDontTranslate){1} in (RedDontTranslate){{stash}} to purchase {2}?',
]);

// 15.12.2026 (raw_lang_diff.mjs + звірка Antigravity): текст, який офіційна DE перекладає, а наші фільтри відкидали.
// Прив'язано до таблиці: те саме значення («trade», «day») в іншій таблиці може бути ключем рушія.
export const FORCE_TABLE_TEXT = {
  ClientStrings: new Set(['trade', 'global', 'day', 'days', 'hour', 'hours', 'minute', 'minutes', 'kills', 'now', 'unique', 'blighted',
    'mods', 'friends', 'Eldritch/Maven', 'Dodge/Sprint', 'Filter/Search', 'Cancel/Exit',
    'Please note: this title is currently in Game preview. Some features may not work correctly and the game may crash from time to time. Please report any bugs to https://www.pathofexile2.com/xboxgamepreviewbugs\nThank you for your understanding and patience. Enjoy the Path Of Exile 2 Game preview!']),
  KeywordPopups: new Set(['Str/Dex', 'Dex/Int', 'Str/Dex/Int']),
  AdvancedCraftingBenchCustomTags: new Set(['[StrDex|Str/Dex]', '[StrInt|Str/Int]', '[DexInt|Dex/Int]', '[StrDexInt|Str/Dex/Int]']),
};
// Колонки «Id», які в цих таблицях є текстом для екрана (DE перекладає): назви поглинених душ, підписи клавіш.
export const ID_TEXT_OK = new Set(['UniqueSoulEntrapment.Id', 'BindableVirtualKeys.Id']);
// Колонки-масиви рядків, які перекладаємо (datWriter пише їх лише з цього списку): кімнати Випробування Сехемів.
export const ARRAY_OK = new Set(['SanctumRoomTypes._c9']);

export function shouldTranslate(column, value, table) {
  if (!value) return false;
  if (table && FORCE_TABLE_TEXT[table]?.has(value)) return true;
  if (table && ID_TEXT_OK.has(`${table}.${column}`) && !value.startsWith('[DNT')) return true;
  if (FORCE_TEXT.has(value)) return true;
  if (/^_c\d+$/.test(column ?? '') && !(table && (UNNAMED_OK.has(`${table}.${column}`) || ARRAY_OK.has(`${table}.${column}`)))) return false;
  if (value.startsWith('[DNT]')) return false;
  if (table && SKIP_TABLES.has(table)) return false;
  if (table && SKIP_TABLE_COLUMNS.has(`${table}.${column}`)) return false;
  if (table && KEEP_SOURCE_TABLE_COLUMNS.has(`${table}.${column}`)) return false;
  if (SKIP_COLUMNS.has(column)) return false;
  if (SKIP_COLUMN_RE.test(column)) return false;
  if (looksLikeReference(value)) return false;
  if (looksLikeIdentifier(value)) return false;
  if (looksLikeScript(value)) return false;
  return true;
}

// Value-only predicate (no column) for purging a cache built before these rules.
export function valueIsNonText(value) {
  return !value || value.startsWith('[DNT]')
    || looksLikeReference(value) || looksLikeIdentifier(value) || looksLikeScript(value);
}
