# SMM-дашборд: пакет для Claude Code

Обсяг — тільки вкладка SMM. Промо сюди не входить.

1. Розпакуй архів у корінь репозиторію `pr-okrs-dashboard` (наприклад, у папку `docs/smm-redesign/`).
2. Відкрий Claude Code у репозиторії й напиши:

   > Прочитай `docs/smm-redesign/PROMPT.md` і всі файли з `docs/smm-redesign/` (макети в `design/`, правки й API в `reference/`). Реалізуй етап 1, після нього зупинись і покажи, що зробив.

3. Після перевірки етапу 1 — попроси етап 2 (LinkedIn).

## Що всередині
- `PROMPT.md` — детальне ТЗ по етапах + чекліст «не загубити».
- `design/smm-page.html` / `.png` — фінальний макет SMM-сторінки (Instagram + LinkedIn).
- `reference/anya-feedback.md` — оригінальні правки Ані + рішення Христини.
- `reference/linkedin-api-test.md` — перевірені запити LinkedIn API та їхні результати.

Змінні в Railway вже налаштовані: `LINKEDIN_ACCESS_TOKEN` (новий, з правами на сторінку) і `LINKEDIN_ORGANIZATION_ID=71226745`.
