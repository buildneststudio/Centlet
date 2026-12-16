# Using Centlet

[Installation](../README.md) · [Backups](self-hosting.md#backups-and-updates) · [Diagnostics](diagnostics.md)

## Add Centlet to your phone

Open your Centlet HTTPS address. On iPhone, use **Share → Add to Home Screen** in Safari. On Android, choose **Install app** or **Add to Home screen** in your browser menu. If an existing shortcut is blank after an update, remove the shortcut and add Centlet again.

## Record entries and debts

Choose a category for each new expense. Income categories are optional. Add categories such as Salary, Overtime or Bonus in **Settings → Categories** and select them when entering income.

Open **Transactions** to see money moving in both directions. **All** shows the month's remaining amount. **Money out** shows purchases, subscription payments, debt payments and any loans you chose to record. **Money in** includes income and repayments you receive. Select the filter icon to narrow the list by category or source.

On a phone, Income and Remaining appear below the spending chart. Turning off **Show income summaries** in Preferences hides these figures on Home and in full PDFs. You can still record income and find it under **Money in**.

While an entry saves, the form locks and a ring appears inside the button. The ring fills as receipts upload. A checkmark means Centlet confirmed the save. If an upload is too large, remove a file or choose a smaller one and retry in the same form. If Centlet asks you to reload, check Transactions for the entry before adding it again.

On desktop, a date with multiple entries has an arrow beside it. Select the date to hide or show those entries. When a day has both money in and money out, the two totals stay separate.

In **Transactions**, use the two icons next to Search to switch views. The list icon shows entries by date. The stacked rows icon groups them by category and direction. Tap a category to see its share of monthly spending or income. Search and filters narrow the list while the chart shows the category’s share of the full month.

Scroll anywhere on the page, including the side margins, to move through Transactions, Subscriptions and Debts. The filters stay in reach on taller screens. On Home, choose **View all** under Recent activity or Upcoming for a continuous list. Open a subscription or debt to see its history by year. Tap a payment to edit the amount, date, notes or files. Debt payments stay linked to the original debt. Press and hold a row on your phone or use **Shift + F10** on a keyboard for quick actions.

Open an attachment to read it in the same viewer as your reports. Scroll through a PDF, pinch or double-tap to zoom, and drag to move around. On a computer, double-click or use **+** and **−** to zoom, **R** to rotate an attachment and **0** to reset the view. Tap the filename to switch between attachments. Open **Share** to download the original or share it on supported devices. Closing the viewer returns you to your draft.

After an edit, Centlet keeps your search, filters and scroll position. If a save loses its connection, keep the form open and retry after reconnecting. If Centlet reports a conflict, reload the saved copy and check the record before making another change.

**Undo** is available for 10 seconds after an ordinary entry change, a manual subscription payment, a debt payment change or a budget change made on Home or in Settings. Changes involving attachments and automatic renewals are excluded. A new change or a page refresh ends the offer.

Use **Debt date** for the day the debt began. The next installment date is separate. Centlet leaves the start date blank on older debts until you enter one.

- **I owe** payments appear under **Debt payments**. Each installment reduces the debt balance, Remaining and the available budget.
- **Owed to me** repayments appear under **Repaid me**. They reduce the outstanding balance and increase income and Remaining.
- **Record money lent** is off by default. Enable it under **Owed to me** to count the original amount as spending on the debt date. Leave it off if you recorded the transfer separately. Editing the original amount or date updates the same transaction. Turning it off removes that outflow and keeps the repayments.

Existing payments count in the month you recorded them for. Editing or deleting a payment updates all views. If you previously entered a repayment separately as an expense or income, check for duplicates.

## Track a warranty

Turn on **Track warranty** on an expense or an **I owe** debt. Enter the item and purchase date, choose coverage, and attach the receipt. You can set one reminder for 7 or 30 days before expiry. For an installment purchase, only payments count as spending. The warranty covers the whole item and stays available after the last payment.

Open **Transactions → Warranties** or **Home → Warranties → View all** to find receipts, check expiry dates and log a claim. Deleting the original expense or debt also removes its coverage, claim and receipts.

Email and Telegram can catch up on a missed warranty reminder while coverage is still active. Each enabled channel tracks delivery separately.

## Review a month

On Home, tap a category name to filter recent activity. Tap its **›** arrow to see the full month's payments, the category's share of spending and any budget left. In grouped Transactions, tap a spending category for the same view. Use **Add entry** there to start an expense with that category selected.

Tap the comparison below the spending chart to see which categories changed. On 15 December it compares 1–15 December with 1–15 November. A later payment already entered for December extends the comparison through that date. A finished month compares with the whole previous month.

Choose **PDF** beside the spending chart for one month, or open **Reports** and choose a period first. A **Full financial report** includes an overview, historical comparison, category budgets, subscriptions and debts. Page 4 shows current balances and up to seven commitments for the 30 days starting today.

For a **Filtered report**, select a spending category, open a category in Transactions, or choose a plan in the Subscriptions report. This PDF shows the selection’s total and daily breakdown. The optional transaction pages use the same selection. Check the preview title before sharing.

Scroll through the pages or select a section in the contents. Turn on **Transactions** to append dates, categories, directions and amounts. Notes and attachments stay out of the export. Use the share icon to download the PDF or share it on supported devices. Keep the report private.

## Explore reports

Select the expand icon beside a Home chart. Reports open on **This month**. On a phone, tap **Reports** to switch views. On desktop, use the tabs. Your period stays selected as you switch. **Warranties** always shows coverage as of today across all purchase dates.

If you were browsing another month, choose **Home month** to report on it. Rolling periods end in the month selected on Home. For example, with October selected, **Last 3 months** covers August through October. Choose a calendar period for a specific year or **Custom range** for exact dates.

- Under **Spending**, choose a category to see how its total changed over time.
- Under **Subscriptions**, the solid line shows recorded payments. Select a point for details. Automatic entries marked **Review** stay out of the price history until you confirm them. Dots show projected renewals at the current plan price. The percentage compares the first and last recorded prices in the selected period.
- If a plan rises from 20 to 22, edit its amount or turn on **Use this amount for future renewals** when recording the new payment. Leave the switch off for a one-time exception. Earlier payments keep their recorded amounts.

## Import and export

Open **Settings → Import & export → Export data**. Choose all years or a single year. The default Excel workbook has a sheet for each section with frozen headings, filters, formatted amounts and dates. Choose CSV for a ZIP of individual text files. The server streams the download to your browser.

A year includes dated transactions, payments, budget rules and warranty purchases, plus debts and subscriptions started, due or paid in that year. All categories are included for reference. A subscription payment appears in transactions. Debt payments and money lent are recorded separately to avoid duplicates.

Turn on **Include attachments** to package the spreadsheet with ordinary images and PDFs in a ZIP. The **Attachments** sheet or `attachments.csv` lists each original file name, owning record and path. Folders use the transaction date, payment date, debt start or plan renewal, with `Undated` for missing dates. A missing file interrupts the export. Restore the file or export without attachments. **Anyone with the downloaded workbook or ZIP can read it.** Keep it private.

### Add records from Excel or CSV

1. Choose **Import data**, select a record type and download its template. Replace or delete the example in row 2. An unchanged example is skipped. Keep the headings and the Excel tab name. The Instructions sheet explains the fields. Save as `.xlsx` with values only, or use a comma-separated UTF-8 CSV. Older CSV headings still work. Limit each batch to 10,000 rows and 5 MiB of data. Use dates like `2026-12-15` and amounts like `1250.50` in your account currency. Use existing category names or IDs. Leave optional fields blank.
2. New IDs can be blank. For linked records, supply your own unique IDs or use the IDs in an export. IDs can contain letters, digits, underscores, colons and hyphens. A repeated file skips previously imported IDs. Give separate purchases distinct IDs if their details are identical across batches.
3. Choose **Preview**. Review new and skipped counts, sample rows, automatic plans and reminders. Confirm to add the records. Invalid rows stop the whole batch. Fix the indicated row, preview again and confirm. An account change between preview and import requires another preview.

| Template | What to enter |
| --- | --- |
| Transactions | Date, `income` or `expense`, positive amount. Title, category and notes are optional. Import referenced subscriptions first. |
| Subscriptions | Name, amount, frequency and a next due date for recurring plans. The frequency defaults to monthly. Set `automatic` to `true` only to record due payments automatically. |
| Debts | Name, direction (`owe` or `owed`), original amount and start date. For fixed installments include an installment amount, frequency and next due date. |
| Debt payments | Debt ID, date and amount. Use `historical=true` for past payments already reflected in the next due date. Import new and historical payments separately. |
| Warranties | Purchase type (`transaction` or `debt`), purchase ID, item and expiry. Only ordinary purchases and debts you owe can have warranties. Optional reminder days are 0, 7 or 30. A claim needs a filed date and a status of Filed, In progress, Repaired, Replaced, Refunded or Declined. Existing warranties are skipped. |

Use [Backup & restore](self-hosting.md#backups-and-updates) to replace a complete account, including attachments. Spreadsheet import adds records and links payments and warranties. Categories, budgets and the attachment index in an export are reference sheets.

## Use monthly budgets

1. In **Settings → Preferences**, turn on **Track budget**. Use **+** beside **Monthly budget** to set an optional total.
2. On Home, choose a month and turn on **Budget** above the spending chart. Use the pencil to edit the total. Choose a category to set or change its limit. You can use either kind of budget on its own.
3. Choose **This month only** for a temporary change or **This month and future months** to start a recurring limit. Later scheduled changes still apply. **Remove** follows the same choice.
4. Expand the chart for **Reports → Budget**. Select a single month to edit limits. Longer periods sum monthly budgets, and partial months use the full monthly limit.

Each expense, including a recorded subscription payment or an **I owe** repayment, counts once toward the total. Category limits never deduct from the total, and warnings never prevent a purchase. **Remaining** means income minus spending. **Budget left** means the monthly budget minus spending.

Refreshing resets the Home switch to spending. Turning off tracking hides budget controls and keeps your saved limits. Budgets are included in account backups and currency changes.
