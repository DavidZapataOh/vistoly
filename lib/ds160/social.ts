import { transliterateToAscii } from "@/lib/ds160/format";
import { splitAnswer } from "@/lib/ds160/lists";

/** The DS-160 has a list with these networks. Any other one goes in its next question, about other websites. */
const LISTED: Array<[RegExp, string]> = [
  [/\blinked\s?in\b/i, "LINKEDIN"],
  [/\bpinterest\b/i, "PINTEREST"],
  [/\breddit\b/i, "REDDIT"],
  [/\btumblr\b/i, "TUMBLR"],
  [/\byou\s?tube\b/i, "YOUTUBE"],
  [/\bflickr\b/i, "FLICKR"],
  [/\bmy\s?space\b/i, "MYSPACE"],
  [/\bask\.?fm\b/i, "ASK.FM"],
  [/\bvine\b/i, "VINE"],
  [/\b(vkontakte|vk)\b/i, "VKONTAKTE (VK)"],
  [/\bfacebook\b/i, "FACEBOOK"],
  [/\binstagram\b/i, "INSTAGRAM"],
  [/\btwitter\b/i, "TWITTER"],
];

export type SocialAccount = { network: string; user: string; listed: boolean };

/** "LinkedIn anaperez", "linkedin: anaperez" and "anaperez en LinkedIn" say the same. Null without both parts. */
export function readSocialAccount(text: string): SocialAccount | null {
  const plain = text.trim();
  const clean = (user: string) => user.replace(/^[\s:;=-]+|[\s:;=-]+$/g, "").replace(/\s+(en|de|in)$/i, "").trim();
  for (const [pattern, network] of LISTED) {
    // The address of a profile names the network too.
    if (!pattern.test(plain)) continue;
    const user = /^(https?:|www\.)/i.test(plain) ? plain : clean(plain.replace(pattern, " ").replace(/\s+/g, " "));
    return user ? { network, user, listed: true } : null;
  }
  const match = /^([^\s:]+)\s*[:\s]\s*(.+)$/.exec(plain);
  const user = match ? clean(match[2]!) : "";
  return match && user ? { network: transliterateToAscii(match[1]!).toUpperCase(), user, listed: false } : null;
}

export function readSocialAccounts(text: string): Array<SocialAccount | null> {
  return splitAnswer("socialOther", text).map(readSocialAccount);
}
