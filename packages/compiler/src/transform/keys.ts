/** The names that `event.key` can have, hyphenated, and the short ones that the runtime knows. */
const KEYS = new Set(
  `esc space up down left right delete
  alt alt-graph caps-lock control fn fn-lock hyper meta num-lock scroll-lock shift super symbol
  symbol-lock enter tab arrow-down arrow-left arrow-right arrow-up end home page-down page-up
  backspace clear copy cr-sel cut erase-eof ex-sel insert paste redo undo accept again attn cancel
  context-menu escape execute find help pause play props select zoom-in zoom-out brightness-down
  brightness-up eject log-off power power-off print-screen hibernate standby wake-up all-candidates
  alphanumeric code-input compose convert dead final-mode group-first group-last group-next
  group-previous mode-change next-candidate non-convert previous-candidate process
  single-candidate hangul-mode hanja-mode junja-mode eisu hankaku hiragana hiragana-katakana
  kana-mode kanji-mode katakana romaji zenkaku zenkaku-hankaku call camera camera-focus end-call
  go-back go-home headset-hook last-number-redial notification manner-mode voice-dial close new
  open print save unidentified key11 key12 mail-forward mail-reply mail-send`.split(/\s+/),
);
/** Groups of keys of phones, remote controls and media keyboards, and `F1` to `F24`. */
const GROUP =
  /^(?:f(?:[1-9]|1\d|2[0-4])|(?:audio|browser|launch|media|microphone|soft|speech|t-v)-.+|soft\d)$/;

/** Whether a keyboard event can have the key `name`, a modifier such as `enter` or `page-down`. */
export const isKey = (name: string): boolean =>
  /^.$/u.test(name) || KEYS.has(name) || GROUP.test(name);
