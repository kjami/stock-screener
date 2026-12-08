# What's new

The stock screener suggests up to five large US companies (from the S&P 100) that suit an investor's risk level and current holdings. Every suggestion explains itself using the company's own annual report and recent news. It is an educational project, not financial advice.

Newest changes first.

---

## December 7, 2026: online demo, safety checks and guides

**Try it online.** The screener now runs on a public website, [stock-screener.kish.rocks](https://stock-screener.kish.rocks). Visitors bring their own AI key (from OpenAI, Anthropic or Google); the key stays in their browser tab and is never stored. Without a key, you can still browse the data, the results and the explanations.

**Safety checks on every answer.** Before an answer is shown, the screener now checks it and fixes what it can:

- A suggestion that breaks the rules is removed, with the reason shown. For example: a company you already own, one that is too risky for your profile, or one that would put too much of your money in a single industry.
- A quote the AI says comes from an annual report or a news story is removed if that source can't be found.
- Company figures, such as dividends and growth, always come from the stored data, not from the AI's memory.
- Wording that sounds like a promise or personal advice ("guaranteed", "you should buy") is flagged.
- Any news headline that tries to give the AI instructions is left out before the AI reads it.

Everything the checks change is listed in a 🛡 box under the answer.

**Clearer warnings.** If the search through annual reports can't run at full strength, the page now says why, so it is easier to fix.

**Updates are tested first.** Every change is now tested automatically, including a short real run of the screener that must reach a quality bar, before it reaches the website. A regular ping keeps the free website from falling asleep, so it opens quickly.

**Guides for developers.** New written guides explain how the project is built, how it is tested and how it is put online. Every piece of the code now has a short description.

---

## December 4, 2026: a winner, and an app to try it

**Choosing the best approach.** The four ways of answering (see December 3) were each scored on 30 test investors. An independent AI reviewer scored quality, and it agreed closely with a person's own scores before it was trusted. The **guided approach** won: its answers were nearly as good as the most elaborate approach, at about a fifth of the cost (around 2 cents per answer), and its suggestions were the most consistent from one run to the next.

**A test app.** You can now pick a sample investor or enter your own holdings, and see:

- suggestions appear as they are written;
- whether your holdings match your stated risk level;
- a verdict on any company you search for, plus better-suited alternatives.

Each suggestion shows quick checks (does it fit your profile, are its sources real) and links to the annual-report passages and headlines it relies on. The app also has a **Results** page, an **Architecture** page that shows how each approach works, a glossary, and light and dark themes.

**More reliable searching.** If the annual-report search can't use its smart matching, it falls back to simple keyword matching instead of failing, and the app says so.

---

## December 3, 2026: four ways to answer

Four approaches were built so they could be compared fairly on the same questions:

| Approach | How it works |
| --- | --- |
| **From memory** | The AI answers from what it already knows, with no data. Used as a baseline. |
| **Guided** | The program does the number-crunching and gathers the evidence; the AI makes one choice and explains it. |
| **Single assistant** | One AI assistant looks things up itself, step by step. |
| **Team of assistants** | A lead AI hands work to four specialists (screening, annual reports, news, portfolio fit) and combines their findings. |

The rules for choosing the winner, and how the AI reviewer would score, were written down **before** any scores existed, so the choice couldn't be bent to fit the results.

**Reading the news.** Each suggestion now includes whether recent headlines about the company are positive, neutral or negative, with the headlines it relied on.

---

## December 2, 2026: measuring quality and reading annual reports

**A scorecard.** Every answer is now checked automatically:

- Do the suggestions match the investor's risk level?
- Are the quoted sources real?
- Are the numbers right?
- Does the mix avoid piling into one industry?
- When holdings don't match the investor's risk level, does the answer notice and help fix it?

Cost and speed are tracked too.

**Annual reports.** The latest annual report (Form 10-K) of all 100 companies was downloaded, and the two most useful parts were pulled out: the **risks** the company warns about, and management's **discussion of results**. That is about 10,500 short passages the screener can search and quote. Mixing "meaning" search with plain keyword search raised how often the right passage is found in the top five results from 77% to 90%.

---

## November 25–26, 2026: the foundations

- **The companies:** the 100 large US companies in the S&P 100, each with its industry. Google's second share class is left out, so the same company can't be suggested twice.
- **The data:** a snapshot taken on November 25 of each company's key figures (how much it moves with the market, dividend, growth and cash), plus 500 recent headlines. Everyone is tested against the same frozen data, so results can be compared fairly. One bank with incomplete data was set aside, and five banks' growth figures were corrected, with the reasons recorded.
- **The rules:** what each risk level allows (conservative, balanced and aggressive), and a rule that suggestions must not make a portfolio lean harder into one industry.
- **The test investors:** 30 sample investors, 10 per risk level. In 12 of them, the holdings don't match the investor's stated risk level, to test whether the screener notices. The set was frozen before anything was tried on it.
- **The basics:** a setup that works with several AI providers, a log of every step the AI takes, and a practice mode that needs no AI at all.
