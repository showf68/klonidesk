<p align="center">
  <img src="./assets/hero.png" width="100%" alt="KloniDesk — סביבת עבודה מקומית עבור Claude Code, Codex ו־Gemini" />
</p>

# KloniDesk

**סביבת עבודה מקומית, מהירה וקלה עבור Claude Code, Codex ו־Gemini — יחד עם דפדפן Chrome האמיתי שלכם.**  
Node.js נקי (**ללא חבילות npm**, ~60 מ״ב זיכרון, ~176 ק״ב בפתיחה). הכול רץ מקומית במחשב שלכם עם המנויים הקיימים שלכם.

[English](README.md) · [Français](README.fr.md)

> KloniDesk הוא מיזם קוד פתוח עצמאי (רישיון MIT), שאינו מפותח או נתמך על ידי Anthropic, OpenAI או Google. הוא מפעיל את כלי שורת הפקודה הרשמיים במחשב שלכם (`claude`, `codex`, `agy`); ללא חשבון ענן צד שלישי, ללא מתווך וללא איסוף נתונים.

---

## למה KloniDesk?

- **כל הסוכנים והחשבונות במקום אחד** — שיחות **Claude Code**, **Codex** ו־**Gemini (Antigravity)** זו לצד זו, עם ניהול **ריבוי חשבונות לכל מנוע**, מדי מכסות בזמן אמת ומעבר אוטומטי.
- **שליטה בדפדפן Chrome האמיתי שלכם (`extension/`)** — תוסף Chrome מובנה שמאפשר לכל שיחה (Claude, Codex או Gemini) לעבוד עם הכרטיסיות והחשבונות שכבר מחוברים אצלכם, כולל זיכרון אתרים, מתכונים חוזרים ורשימת אתרים מוגנים.
- **ללא תלויות, עלייה מיידית** — Node.js נקי בלבד (ללא Electron וללא `node_modules`), דחיסת Brotli/Gzip וטעינה מדורגת של חלונות משניים.
- **100% מקומי ופרטי** — מאזין רק ל־`127.0.0.1` כברירת מחדל, עם אסימון אקראי לכל הפעלה ו־CSP קשיח.
- **בנוי לעבודה יומיומית** — אשף הפעלה ראשונה עם התקנת כלי CLI בלחיצה אחת, סייר קבצים, צפייה בשינויים וחזרה אחורה, משימות מתוזמנות, הכתבה קולית, חיפוש מהיר (`Ctrl+K`), מצב בהיר/כהה, ותמיכה מלאה בעברית (RTL), צרפתית ואנגלית.

---

## התקנה והפעלה מהירה (100% מקומי)

### דרישות
- [Node.js](https://nodejs.org) 22 ומעלה
- Chrome, Chromium או Edge
- לפחות כלי CLI אחד (`claude`, `codex` או `agy`) — או התקנה ב**לחיצה אחת** ממסך הפתיחה

### 1. התקנה והפעלה בשורה אחת

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/showf68/klonidesk/main/install.ps1 | iex
```

**macOS / Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/showf68/klonidesk/main/install.sh | bash
```

**או ידנית עם Git:**
```bash
git clone https://github.com/showf68/klonidesk.git
cd klonidesk
node kloni.js
```

---

### 2. הפעלת תוסף Chrome (2 שלבים)

1. פתחו ב־Chrome את הכתובת `chrome://extensions` והפעילו **מצב מפתח** (Developer mode).
2. לחצו על **טעינת תוסף לא ארוז** (Load unpacked) ובחרו את התיקייה `extension/` בתוך תיקיית KloniDesk.

התוסף מתחבר אוטומטית ל־KloniDesk המקומי שלכם בלי להגדיר כתובות או מפתחות.

---

## בדיקות

```bash
node tools/check-page.js src && node tools/check-page.js
node test/compression-et-lazy.js
node test/version-publique.js
node test/page-erreurs.js
```

## אופציונלי / מתקדם

KloniDesk מיועד קודם כול לעבודה מקומית. המאגר כולל גם רכיבים אופציונליים להמשך: שרת Linux עצמאי (`server/`), גישה מרחוק מקופלת בתחתית מסך ההגדרות, ואפליקציית אנדרואיד ניסיונית (`android/`).

## רישיון

MIT — ראו [LICENSE](LICENSE).
