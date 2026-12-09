export type Lang = "en" | "ar";

export const strings = {
  en: {
    title: "Chat with us",
    subtitle: "We usually reply in a few seconds",
    greeting: "Hi! How can I help you today?",
    placeholder: "Type your message…",
    send: "Send",
    close: "Close chat",
    verifying: "Just a moment…",
    verifyFailed: "We couldn't start the chat. Please refresh and try again.",
    rateLimited: "Too many chats started from your network. Please try again in a minute.",
    connecting: "Connecting…",
    thinking: "Typing…",
    error: "Something went wrong. Please try again.",
    newChat: "Start a new chat"
  },
  ar: {
    title: "تواصل معنا",
    subtitle: "عادةً نرد خلال ثواني",
    greeting: "هلا! شلون أقدر أساعدك اليوم؟",
    placeholder: "اكتب رسالتك…",
    send: "إرسال",
    close: "إغلاق المحادثة",
    verifying: "لحظة من فضلك…",
    verifyFailed: "ما قدرنا نبدأ المحادثة. حدّث الصفحة وحاول مرة ثانية.",
    rateLimited: "في محادثات كثيرة من شبكتك. حاول بعد دقيقة.",
    connecting: "جاري الاتصال…",
    thinking: "يكتب…",
    error: "صار خطأ. حاول مرة ثانية.",
    newChat: "ابدأ محادثة جديدة"
  }
} satisfies Record<Lang, Record<string, string>>;

export function detectLang(): Lang {
  const param = new URLSearchParams(location.search).get("lang");
  if (param === "ar" || param === "en") return param;
  return navigator.language?.toLowerCase().startsWith("ar") ? "ar" : "en";
}
