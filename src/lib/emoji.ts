/** Emoji for the picker, by group, each with words to find it by. */
export const EMOJI: Array<{ group: string; items: Array<[string, string]> }> = [
  {
    group: "Smileys",
    items: [
      ["😀", "grin smile happy"], ["😄", "smile happy joy"], ["😂", "joy laugh tears"], ["🤣", "rofl laugh"],
      ["🙂", "slight smile"], ["😉", "wink"], ["😊", "blush smile"], ["😍", "heart eyes love"],
      ["🥳", "party celebrate"], ["😎", "cool sunglasses"], ["🤔", "thinking hmm"], ["🤨", "raised eyebrow doubt"],
      ["😐", "neutral meh"], ["🙄", "eye roll"], ["😅", "sweat smile relief"], ["😬", "grimace awkward"],
      ["😴", "sleep tired"], ["🤯", "mind blown"], ["😢", "cry sad"], ["😭", "sob crying"],
      ["😡", "angry mad"], ["😱", "scream shock"], ["🤗", "hug"], ["🫡", "salute"],
      ["🙃", "upside down"], ["😇", "innocent angel"], ["🤩", "star struck"], ["🫠", "melting"],
    ],
  },
  {
    group: "Hands",
    items: [
      ["👍", "thumbs up yes ok +1"], ["👎", "thumbs down no -1"], ["👏", "clap applause"], ["🙌", "raised hands hooray"],
      ["🙏", "pray thanks please"], ["👋", "wave hello bye"], ["🤝", "handshake deal"], ["💪", "muscle strong"],
      ["👌", "ok perfect"], ["✌️", "peace victory"], ["🤞", "fingers crossed luck"], ["👀", "eyes look"],
      ["☝️", "point up"], ["👉", "point right"], ["✍️", "writing"], ["🫶", "heart hands"],
    ],
  },
  {
    group: "Work",
    items: [
      ["✅", "check done yes"], ["☑️", "checked box"], ["❌", "cross no wrong"], ["⚠️", "warning"],
      ["🚀", "rocket launch ship"], ["🔥", "fire hot lit"], ["💯", "hundred perfect"], ["🎯", "target goal"],
      ["📈", "chart up growth"], ["📉", "chart down drop"], ["📊", "bar chart report"], ["🔍", "search find seo"],
      ["📝", "memo note"], ["📌", "pin"], ["📎", "paperclip attach"], ["📅", "calendar date"],
      ["⏰", "alarm deadline"], ["⏳", "hourglass waiting"], ["💡", "idea bulb"], ["🐛", "bug"],
      ["🛠️", "tools fix"], ["🔗", "link"], ["📣", "announce megaphone"], ["💬", "speech chat"],
      ["📧", "email mail"], ["💰", "money bag"], ["🏆", "trophy win"], ["🧠", "brain"],
    ],
  },
  {
    group: "Symbols",
    items: [
      ["❤️", "heart love red"], ["🧡", "orange heart"], ["💚", "green heart"], ["💙", "blue heart"],
      ["⭐", "star"], ["✨", "sparkles"], ["🎉", "tada party"], ["🎊", "confetti"],
      ["👑", "crown"], ["⚡", "zap lightning fast"], ["🌟", "glowing star"], ["☕", "coffee"],
      ["🍕", "pizza"], ["🍰", "cake"], ["🌈", "rainbow"], ["☀️", "sun"],
      ["🟢", "green circle online"], ["🟡", "yellow circle"], ["🔴", "red circle"], ["⚪", "white circle"],
      ["➡️", "arrow right"], ["⬆️", "arrow up"], ["⬇️", "arrow down"], ["🔁", "repeat again"],
    ],
  },
];

const RECENT_KEY = "rankyfy:desktop:emoji";

export function recentEmoji(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((e) => typeof e === "string").slice(0, 16) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(emoji: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([emoji, ...recentEmoji().filter((e) => e !== emoji)].slice(0, 16)));
  } catch {
    /* storage blocked */
  }
}
