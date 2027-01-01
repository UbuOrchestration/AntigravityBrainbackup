# Garage Sale Sleuth (`32825`)

Curates Thursday, Friday, and Saturday 7:30 AM ET yard, garage, moving, community, and estate sale drops around **10134 Willow Grove Ct, Orlando, FL 32825** (with SR-408 & SR-417 toll roads enabled) and emails the ranked route to `Michaelkenna3@gmail.com` via AgentMail (`kennamealmate@agentmail.to`).

## Browser Listings JSON Schema (`data/browser_listings.json`)

```json
{
  "fetchedDateEt": "YYYY-MM-DD",
  "sourcesChecked": [
    "Facebook Marketplace (32825 Public)",
    "Orlando Craigslist (gms)"
  ],
  "listings": [
    {
      "source": "Facebook Marketplace",
      "saleType": "Garage/Yard Sale",
      "title": "Big Garage Sale",
      "url": "https://www.facebook.com/marketplace/item/...",
      "street": "2772 Madrigal Ln",
      "city": "Orlando",
      "state": "FL",
      "zip": "32828",
      "dateLabel": "Sat 12/19 8am-2pm",
      "description": "Pokemon cards, power tools, baby clothes, furniture..."
    }
  ]
}
```

## Commands

- Fetch public HTTP feeds: `node scripts/fetch_public_sources.mjs`
- Dry-run curate & write report (no email): `node scripts/curate_and_email.mjs --dry-run`
- Full curate, write report & send AgentMail: `node scripts/curate_and_email.mjs`
