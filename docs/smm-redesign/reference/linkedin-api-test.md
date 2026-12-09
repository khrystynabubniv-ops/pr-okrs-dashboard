# LinkedIn: перевірені запити (09.12.2026)

Токен — `LINKEDIN_ACCESS_TOKEN` (вже оновлений у Railway, той самий токен, що для Промо).
Сторінка Universe — `LINKEDIN_ORGANIZATION_ID=71226745` (змінна вже додана в Railway, сервіс `pr-okrs-dashboard`).

Права токена (застосунок LinkedIn «Promo Board», продукт Advertising API):
`r_ads`, `r_ads_reporting`, `rw_ads`, `r_organization_admin`, `rw_organization_admin`, `r_organization_social`.

Спільні заголовки:
```
Authorization: Bearer <token>
Linkedin-Version: 202611
X-Restli-Protocol-Version: 2.0.0
```
`ORG = urn%3Ali%3Aorganization%3A71226745`
Інтервал часу (листопад 2026): `timeIntervals=(timeRange:(start:1793491200000,end:1796083200000),timeGranularityType:DAY|MONTH)`

| Що | Запит | Результат |
|---|---|---|
| Загальна к-ть підписників | `GET /rest/networkSizes/{ORG}?edgeType=COMPANY_FOLLOWED_BY_MEMBER` | 200 · `{"firstDegreeSize":14348}` |
| Нові підписники | `GET /rest/organizationalEntityFollowerStatistics?q=organizationalEntity&organizationalEntity={ORG}&timeIntervals=(...DAY)` | 200 · по днях `followerGains.organicFollowerGain` + `paidFollowerGain` → сума за місяць |
| Page views / Unique visitors | `GET /rest/organizationPageStatistics?q=organization&organization={ORG}&timeIntervals=(...MONTH)` | 200 · `totalPageStatistics.views.allPageViews = {pageViews: 4496, uniquePageViews: 1891}` за листопад. **Брати з MONTH**, бо денні unique не сумуються |
| Impressions | `GET /rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity={ORG}&timeIntervals=(...DAY)` | 200 · по днях `totalShareStatistics.impressionCount` (+ uniqueImpressionsCount, clickCount, likeCount, commentCount, shareCount) → сума |
| Пости | `GET /rest/posts?author={ORG}&q=author&count=50` + заголовок `X-RestLi-Method: FINDER` | 200 · є `publishedAt`, текст (`commentary`), контент/медіа |

## Нюанси
- **Пагінація:** відповіді статистики з DAY приходять по 10 елементів (`paging.count=10`). Треба передавати `start`/`count` і добирати весь місяць.
- **Порожній інтервал:** з MONTH приходить ще й порожній елемент з `start=end` — ігнорувати.
- **Рекламні «dark posts»:** за листопад список постів повернув 19 штук, з них 17 створені 06.11 протягом ~25 хв — це креативи з Campaign Manager, вони не показуються в стрічці. Відфільтрувати: лишати тільки пости, опубліковані в стрічку (перевірити поле `distribution.feedDistribution` ≠ `NONE` / `lifecycleState=PUBLISHED`; підтвердити на реальній відповіді). Реальних органічних постів у листопаді, схоже, 2 (04.11 і 25.11).
- **Статистика по кожному посту:** той самий `organizationalEntityShareStatistics` з параметром `shares=List(urn:li:share:…)` або `ugcPosts=List(urn:li:ugcPost:…)` (залежно від URN поста).
- **Картинки постів:** у пості є URN зображення (`urn:li:image:…`) → `GET /rest/images/{urn}` дає `downloadUrl`. Ці URL тимчасові → при синхронізації зберігати картинку в себе (БД/сховище) або проксіювати. Ендпоінт картинок ще **не тестувався**.
- Помилки 401/403 показувати людською мовою, як це вже зроблено в `server/promo/linkedin.js` (`mapLinkedInHttpError`).
