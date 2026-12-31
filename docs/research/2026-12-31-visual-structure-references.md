# Vistoly visual structure references

60 Mobbin screens, five for each of 12 Vistoly screen types. The goal is to replace paragraphs with visual structure while keeping all product functionality and the approved visual design.

Saved in the private Mobbin collection [Vistoly visual structure](https://mobbin.com/collections/371608d8-be9f-4878-a20d-c72affddd90d/mobile/screens). The collection also contains six earlier selections that were replaced in this document by more suitable screens.

## Rules for applying these references

- Every visual should carry information that currently appears as text. Remove or shorten the corresponding copy; do not add illustrations on top of unchanged paragraphs.
- Pair icons with short Spanish labels, and avoid relying on color alone to communicate status.
- Keep the agreed flow: the free diagnostic has no interruption; general data authorization happens once on /cuenta when starting the process; passport scanning has its own sensitive-data authorization; checkout shows the authorization only as a fallback. Checkboxes start unchecked. Buttons remain clickable and explain what is missing if the user has not consented.
- Preserve required disclosures under Colombian Ley 1581, keep the Vistoly service fee separate from the USD 185 consular fee that the customer pays directly, and never imply guaranteed visa approval.
- Keep the checkout button as "Pagar $ 199.000" (or the corresponding actual amount), without naming the payment processor.
- Show dates in natural Spanish, for example "15 de marzo de 2027 a las 8:30 a. m.".
- Review the resulting interface with Impeccable.

## 1. Account / start your process

**Recommended application:** Show a compact visual of the three upcoming steps (cuenta → expediente → revisión), one Google button with the official logo, email, and the existing single data-authorization checkbox.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [YNAB (mobile)](https://mobbin.com/screens/bcc5cb06-f8cf-4ec2-baff-75b25bf38130) | YNAB leads with an illustrated panel and a one-line purpose, followed by Apple, Google and email sign-in and a single privacy checkbox. The image sets the context before the user reads anything. The screenshot shows the checkbox selected; Vistoly must still start with it unchecked. | Account |
| [Turo (mobile)](https://mobbin.com/screens/9061a9e9-712d-4699-908a-447a4fd0d5c7) | Turo puts the full-color Google logo and Apple logo beside the sign-in labels, and separates marketing emails from the terms agreement with two short checkboxes. Its terms checkbox appears preselected in this screenshot; do not copy that behavior. | Account |
| [Skip (mobile)](https://mobbin.com/screens/c5d160db-e85e-46a4-afbc-2ee0f272eb17) | Skip uses a family illustration above the account title and groups Apple, Facebook and Google into recognizable logo buttons. Keep visible text labels on these buttons in Vistoly. | Account |
| [Airbnb (mobile)](https://mobbin.com/screens/ab3008ee-f81f-4ede-a4ec-f279fc52b107) | Airbnb centers its logo above one combined phone/email field and social-login controls. Minimal hierarchy keeps the first action obvious. | Account |
| [Duolingo (mobile)](https://mobbin.com/screens/7cfdef0b-d4ba-4e0a-add7-44bbfc2b7c51) | Duolingo frames account creation as saving progress, with a character holding the user's information and a four-word title. This replaces a paragraph about why an account is needed. | Account after free diagnostic |

## 2. Multi-chapter dossier hub

**Recommended application:** Use one overall progress indicator and illustrated rows for personal data, passport, travel, family, work and review. Each row shows a completion state, and one bottom button continues to the next unfinished section.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [Monzo (mobile)](https://mobbin.com/screens/3bb2b0c6-eaa8-40d3-ae68-6d55e58bbebc) | Monzo stacks four illustrated section cards. Green outlines and checks mark completed sections; the pending identity card has no check. A short status line at the top replaces instructions for navigating the dossier. | Dossier hub |
| [Lloyds Mobile Banking (mobile)](https://mobbin.com/screens/82e6ae99-166c-4886-956b-c3dd8a6b9e56) | Lloyds Mobile Banking shows a large completion check above four short icon rows. Black checks mark finished sections, and the green outline identifies the current section. | Dossier hub |
| [CVS Health (mobile)](https://mobbin.com/screens/387b81ad-b6ed-483c-88d5-5cf2384388b5) | CVS Health places a large 50% completion ring above cards with icons and compact status badges, such as 'Action Needed' or an availability date. | Dossier hub |
| [Target (mobile)](https://mobbin.com/screens/5c2bd4eb-0deb-413f-976c-133844fe32e1) | Target uses collapsible groups, each with a completed/total count, below one overall progress bar. Collapsing chapters keeps a long dossier short. | Dossier hub |
| [Wealthfront (mobile)](https://mobbin.com/screens/ee77658d-37c0-48be-be88-a3312042c294) | Wealthfront presents the account-opening process as a vertical timeline. A check marks the completed step, dots mark upcoming steps, and a short line beside each step gives only the necessary detail. | Dossier hub |

## 3. Long form chapter questions

**Recommended application:** Ask one question or a small related group per screen. Use illustrated choices, flag selectors for countries, separate date fields, and a chapter-labeled segmented progress bar. Put longer help behind an optional help control.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [Lemonade Insurance (mobile)](https://mobbin.com/screens/b83db3b6-4524-4ad3-a808-eb44c5a09897) | Lemonade Insurance labels the current chapter above a segmented progress bar. It asks one question at a time, and each answer is a building illustration with a one- or two-word label. | Dossier chapter |
| [Brilliant (mobile)](https://mobbin.com/screens/a4620b17-54f6-4ec4-810f-cc65b243b59e) | Brilliant combines a small illustrated topic icon beside the question, a thin progress bar, and a two-column grid of illustrated answer tiles. | Diagnostic and dossier choices |
| [Lemonade Insurance (mobile)](https://mobbin.com/screens/753f9758-1ef9-4885-8117-7087bdf293e0) | Lemonade Insurance uses checkbox rows with distinct icons for multiple-choice answers. The user can recognize each option visually and select several without reading a description. | Dossier multiple-choice questions |
| [Lightyear (mobile)](https://mobbin.com/screens/3a687e5f-7358-4c82-9d80-a278e354ae5c) | Lightyear groups citizenship and tax-residency answers into compact rows, using the country's flag for instant recognition. A thin progress bar at the top shows position in the flow. | Nationality and travel-history questions |
| [Flo (mobile)](https://mobbin.com/screens/ac738e9a-4e79-45c8-bc56-7d227efc4242) | Flo presents multiple-choice answers as a two-column grid of illustrated icons with short labels. Selected tiles have a colored border, making the user's choices visible without a summary sentence. | Diagnostic and dossier multiple-choice questions |

## 4. Review summary before submitting

**Recommended application:** Lead with a compact traveler/passport summary, then group the dossier by chapter. Show short label-value pairs and one edit control per chapter, with missing or inconsistent items marked by an inline warning.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [CVS Health (mobile)](https://mobbin.com/screens/de707821-e793-408a-b111-d1f9ac09b498) | CVS Health groups review content into a few compact rows with an avatar, shield and check icons, each paired with an edit icon. It replaces a long repeated form. | Dossier review |
| [Airbnb (mobile)](https://mobbin.com/screens/9faa466a-600e-487d-a1d7-a7ecd3428225) | Airbnb starts with the booked item's thumbnail and title, then lists dates, guests and price as short values. Each editable item has its own action, such as 'Change', and payment timing is a choice between two compact radio options. | Dossier review |
| [Warby Parker (mobile)](https://mobbin.com/screens/4b2ea62b-691c-431a-ac47-a63660826252) | Warby Parker groups shipping, delivery and payment into separate sections with an edit action for each. The payment is identified by the Visa logo and the last four card digits. | Dossier review |
| [Revolut (mobile)](https://mobbin.com/screens/bbb103e7-3764-40f6-bc45-e71294fd7ee7) | Revolut surfaces an inline warning at the top of the review and groups details into label-value blocks with inline edit and add actions. | Dossier review with inconsistencies |
| [Neo Financial (mobile)](https://mobbin.com/screens/1ee2584d-f460-487d-acdd-629f4522af45) | Neo Financial shows each previously entered answer as a separate card containing its label, value and an 'Edit' action. The user reviews the whole application in one consistent list. | Dossier review |

## 5. Passport scan and sensitive-data consent

**Recommended application:** Keep the separate sensitive-data consent. Use a passport illustration, three short icon rows for what is collected, why, and how it is protected, and a link to the privacy policy. Then show good/bad capture examples and use an outlined camera frame.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [OKX (mobile)](https://mobbin.com/screens/89a705fe-bc58-4430-bff4-9f2cb50602d8) | OKX shows one large correct ID example and three small incorrect examples labeled only 'Cropped', 'Glare' and 'Blurry', marked with green checks or red crosses. An unchecked consent box sits below. This replaces a list of photography rules. | Passport preparation and consent |
| [Flo (mobile)](https://mobbin.com/screens/39c13cc9-7471-497f-aa8c-390ee28d3e51) | Flo uses a large shield illustration above a sensitive-data consent screen with only two short explanatory points and separate checkboxes. | Passport sensitive-data consent |
| [Lloyds Mobile Banking (mobile)](https://mobbin.com/screens/b5738508-0ec0-4f5c-8b3c-96597bcf7ebe) | Lloyds Mobile Banking uses a large shield above a biometric-consent question and a single explanatory paragraph, followed by 'Agree' and 'Don't agree'. Use the shield to introduce the separate passport authorization, while keeping Vistoly's explicit consent checkbox. | Passport sensitive-data consent |
| [CLEAR (mobile)](https://mobbin.com/screens/a2f06d3a-83db-4c2f-9e5a-e01fd3cc5c3a) | CLEAR draws the passport page outline and marks the machine-readable lines at the bottom directly in the camera view, so the frame itself teaches orientation. | Passport camera |
| [Chime (mobile)](https://mobbin.com/screens/b5f8b32b-2309-426f-9dbc-5007eaf680ef) | Chime shows each capture problem as a pair of wrong and correct document images with a five-word correction. | Passport scan error and retry |

## 6. Group and family members

**Recommended application:** Show the organizer and companions as avatar rows with a name, relationship and completion or invitation status. Put 'Agregar acompañante' as an add slot. Each invited member still gives their own consent.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [Citizen (mobile)](https://mobbin.com/screens/a0e8f284-4ab4-4ccb-9041-81a72547ff91) | Citizen displays members as a horizontal row of avatars, with dashed circles for unused places. Pending invitations appear on the invited person's row, and a toast confirms that an invitation was sent. | Group management |
| [Amazon Shopping (mobile)](https://mobbin.com/screens/6df42a51-5a16-46a3-8e77-763b3835fc9f) | Amazon Shopping shows each household member as an avatar tile with role and adult/child labels, followed by an add tile of the same shape. | Group management |
| [Apple Wallet (mobile)](https://mobbin.com/screens/6e89cddd-a728-4019-aa5e-836ea16515b9) | Apple Wallet shows a single invitation icon and a short sentence about how many people can still be added. Each suggested contact has its own 'Invite' button, and alternative invitation methods sit below with their own icons. | Group invitations |
| [YouTube (mobile)](https://mobbin.com/screens/d00bcfad-e9c8-4b21-a2f5-06b9210e495c) | YouTube groups family members as avatar rows, marks pending invitations on the person's row, and provides distinct add and invite actions. | Group management |
| [Amazon Alexa (mobile)](https://mobbin.com/screens/b8e69ebb-cba8-4dd4-8b3e-e3335a8d3d9b) | Amazon Alexa uses a family illustration and a simple list with one inline add action. The illustration communicates that several people belong together. | Group empty state |

## 7. Interview and quiz practice

**Recommended application:** Show one interview question per screen as a speech bubble beside an illustrated consular interviewer, with a session progress bar, a microphone control, an optional translation button, and short feedback after the answer.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [Duolingo (mobile)](https://mobbin.com/screens/68634e56-78f8-484d-aedb-a2cb6117d216) | Duolingo places a speaker in the center, puts the spoken prompt in a speech bubble with an audio icon, and uses a large microphone button. Top progress replaces explanations of how the exercise works. | Interview practice |
| [Duolingo (mobile)](https://mobbin.com/screens/8a84ecd6-0dd9-4e45-ac97-6c55a230c8b5) | Duolingo keeps translation inside a small control attached to the character's speech bubble. The translated text stays hidden until the user asks for it. | Interview practice with English questions |
| [Duolingo (mobile)](https://mobbin.com/screens/33d32d0d-5778-45c9-bc6d-8496bab70db8) | Duolingo reveals feedback in a green bottom panel with a check icon and one translation line, leaving the question and character visible. | Interview feedback |
| [Glassdoor (mobile)](https://mobbin.com/screens/91dae2ef-4a24-4428-9fee-5f5d02e09939) | Glassdoor shows the interviewer full-screen, labels the role, and places the question over the video. The person on screen establishes the interview context without an explanation. | Simulated consular interview |
| [Speechify (mobile)](https://mobbin.com/screens/bc3a01e5-ade9-424d-940a-646f756a2fac) | Speechify marks a correct answer with a green check, green fill and green border. A character above the question gives a short reaction, and a progress bar tracks the quiz. | Quiz practice |

## 8. Checkout and payment summary

**Recommended application:** Show a compact service card, two clearly separate payment rows (Vistoly service fee paid now; USD 185 consular fee paid directly by the customer later), recognizable payment-method logos, and the existing 'Pagar $ 199.000' button.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [Airbnb (mobile)](https://mobbin.com/screens/e9da847d-3b16-4b23-a21c-d750ea9dbf06) | Airbnb starts the checkout with the purchased item's thumbnail, followed by date, guests, location and price. Price breakdown and payment selection are secondary controls, keeping the initial view short. | Checkout |
| [Airbnb (mobile)](https://mobbin.com/screens/a28898c6-3abf-48d9-8d2d-7cdd41662620) | Airbnb displays the accepted payment brands as a row of logos under the selected payment method, replacing a written list of supported methods. | Checkout payment methods |
| [Wise (mobile)](https://mobbin.com/screens/5c0b1302-b27a-4d93-8e15-45538f98eae2) | Wise orders the confirmation into labeled groups for amounts, recipient details and schedule. The total is visually emphasized, and each editable group has one 'Change' action. | Checkout and fee separation |
| [Wise (mobile)](https://mobbin.com/screens/583351db-e05e-4a34-aea0-8a568d1e91bb) | Wise hides fee details behind a comparison panel with separate 'Breakdown' and 'Comparison' tabs. The comparison uses provider logos and highlights the current provider, replacing a written explanation of fee differences. | Checkout secondary fee details |
| [Grailed (mobile)](https://mobbin.com/screens/536f2165-3bf3-4e8c-a2ff-62467568bff6) | Grailed puts the item thumbnail above shipping and payment rows, identifies the card with the Visa logo, and aligns the price breakdown. The confirm action stays at the bottom. | Checkout |

## 9. Appointment monitoring and alerts

**Recommended application:** Show the current appointment date as a large calendar visual, an active/paused status, the desired date range, and a preview of the WhatsApp alert. Activation should show the notification the user will receive.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [Hopper (mobile)](https://mobbin.com/screens/0b8f7219-e0d7-440d-bfe6-527d8000685f) | Hopper introduces price alerts with an illustration featuring a notification, followed by two vertically connected travel dates. The layout shows what will be watched and when. | Radar activation |
| [Hopper (mobile)](https://mobbin.com/screens/b7c1eab2-e982-433e-95f2-63fb99ee0feb) | Hopper shows the active price with large numbers and a cheerful character, then a coach mark explaining that the route is being watched. The 'Watching' button itself communicates the active state. | Active radar |
| [Hopper (mobile)](https://mobbin.com/screens/64d9fcfa-d0f8-4532-b06c-7610756f1611) | Hopper lists an active flight watch as a thumbnail card with the route, dates and flight type. The card shows what is being monitored without descriptive paragraphs. | Radar list |
| [Wise (mobile)](https://mobbin.com/screens/51e18ccb-0d24-4e86-8f0e-e9021b1192a2) | Wise lists each active alert with a flag, currency pair and short condition, and distinguishes threshold alerts from daily alerts through grouping. | Radar settings and multiple alerts |
| [Zalando (mobile)](https://mobbin.com/screens/112cf398-5569-4dbc-8a43-56d7572a39bf) | Zalando shows a phone mockup displaying sample notifications, including a back-in-stock alert, so users see exactly what turning on notifications will produce. | Radar notification activation |

## 10. Partner / affiliate agency dashboard

**Recommended application:** Put key metrics for a selected period at the top, followed by icon actions to invite clients and copy the referral link. Show recent clients as avatar rows with status badges.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [Dub (web)](https://mobbin.com/screens/cd862d93-2252-4c32-9e90-7e4cf2aff6b4) | Dub combines a period selector, commission chart, task list with counts, referral links and recent commissions with colored status badges into one overview. | Agency dashboard |
| [Revolut Business (mobile)](https://mobbin.com/screens/1a103919-f36b-40e4-9824-b52b8c07f6a8) | Revolut Business leads with revenue for the last 30 days, four circular icon actions, an approval card, and an account-application progress tracker. | Agency dashboard on mobile |
| [Popcorn (mobile)](https://mobbin.com/screens/3fa807c3-bb05-47a7-a1e2-1a7b472727b4) | Popcorn places a gift illustration above the reward amount, splits earnings into earned and pending tiles, and puts a copy icon beside the referral code above the invite button. | Agency referrals |
| [Whatnot (mobile)](https://mobbin.com/screens/2c0f1c3d-beca-4a80-af6c-3eb64b2f085c) | Whatnot explains its referral program in three rows, each with an icon and a bold short title. A copyable invite-link field and a prominent share button sit below. | Agency referrals |
| [Whop (web)](https://mobbin.com/screens/e83e8322-4c82-4914-9649-045845046195) | Whop charts users from different acquisition sources with a legend and lists affiliates in a comparable table below. | Agency referral analytics |

## 11. Empty, loading, success and error states

**Recommended application:** Use a consistent state layout: one meaningful visual, a short title, at most one explanatory line, and one recovery or next action. For loading, show checklist stages that correspond to actual processing.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [Attio (mobile)](https://mobbin.com/screens/394e24a3-bf43-47a7-9664-e34496501661) | Attio shows faded placeholder notifications above its empty-state title, previewing the structure of the content that will appear later. | Empty group, radar and notifications |
| [Hers (mobile)](https://mobbin.com/screens/44f7a26e-46b8-4512-a432-598171fb7885) | Hers shows result loading as a progress bar and three checklist items with completed checks. The current stage indicator below makes waiting understandable without describing the process. | Loading diagnostic or passport processing |
| [MoonPay (mobile)](https://mobbin.com/screens/f5692db8-3524-4280-a7d7-cc85875837de) | MoonPay uses a large service icon, amount and vertical status timeline to show which payment stages are pending and complete. | Payment processing |
| [Ro (mobile)](https://mobbin.com/screens/a4d63257-4ce5-404a-8d75-dda5f782f452) | Ro shows order activity as a vertical timeline with icons for completed, current and future stages. The current stage is highlighted, replacing a written status explanation. | Success after payment or submission |
| [GoPay (mobile)](https://mobbin.com/screens/95483b32-a4d7-4025-b6e7-64220245eff5) | GoPay depicts an offline state with an illustration, a three-word title and two clear recovery actions: view settings or retry. | Error and offline states |

## 12. Diagnostic result and score visualization

**Recommended application:** Show preparation by category with labeled status rows or bars, highlight what is ready and what to prepare, and end with a short timeline of next steps. Avoid any percentage that looks like an approval probability; never promise visa approval.

| Reference | Visual technique and how it reduces text | Applies to |
|---|---|---|
| [Bloom (mobile)](https://mobbin.com/screens/17bcfb4d-547f-485f-a74e-dccac3166ce4) | Bloom breaks the result into three illustrated category tiles with values, followed by a timeline. Users can scan categories without reading a narrative report. | Diagnostic result |
| [Apple Health (mobile)](https://mobbin.com/screens/8a8962d3-7aba-4541-9609-9da559feb039) | Apple Health displays each assessed dimension as a horizontal scale with a labeled marker and short explanation, then lists next steps. | Diagnostic factors |
| [One (mobile)](https://mobbin.com/screens/663e52d6-0dff-4997-a6bf-10855ce9fadf) | One uses a large segmented ring, a history chart, and factor rows with icons and short status labels. | Diagnostic result and factor list |
| [Ahead (mobile)](https://mobbin.com/screens/2f15066f-d1b8-419c-a170-76bb74c5d1bd) | Ahead divides results into highlighted strengths and areas to improve, each with a value, allowing users to see priorities at a glance. | Diagnostic strengths and preparation areas |
| [Pangea (mobile)](https://mobbin.com/screens/4e015b05-c82e-49bd-bcb6-afaaa90c7afd) | Pangea groups upcoming steps as a connected timeline with dates, times and type icons. | Diagnostic next steps |

## How Vistoly applies these references

Patterns are adapted to the D1 Petróleo y Mango system. Screens are not copied from the reference products.

| Screen | References used | What the visual replaces |
|---|---|---|
| `/cuenta` | YNAB, Duolingo, Airbnb | The paragraph under the title becomes a three-step rail: cuenta, expediente, revisión. The Google button is unchanged. |
| `/expediente` | Monzo, CVS Health, Wealthfront | Chapter help sentences leave the rows. Status is a labeled pill plus count. The how-it-works paragraph becomes three short chips. The header rail follows real chapter progress. |
| `/expediente/[capitulo]` | Lemonade, Brilliant, Lightyear | The help sentence moves behind an optional help control. Choice rows keep short labels and a drawn check, not a text glyph. Place questions show country first, with a visible Cambiar control, then a searchable city. Colombian cities come from the static DANE DIVIPOLA list. Continuar validates required answers and progress counts only valid required fields. |
| `/expediente/revision` | CVS Health, Revolut, Neo Financial | Chapter rows show answered label-value pairs when answers exist. Missing items stay marked. The pay explanation shortens to the price and the separate USD 185 fee. |
| `/pasaporte` | Flo, Lloyds, OKX, CLEAR, Chime | Consent reasons become short icon rows. Capture rules become good and bad passport examples. The camera frame stays. |
| `/grupo` and invitation | Citizen, Amazon, YouTube | The privacy paragraph becomes short status chips. Member rows keep avatar, role, and progress. |
| `/practica` | Duolingo, Speechify | The interview is a speech bubble beside an illustrated interviewer. Mode explanations shorten. Typed and silent modes stay. |
| `/checkout` | Wise, Airbnb, Grailed | Service fee and the USD 185 embassy fee are two separate rows. Payment methods stay named in the required sentence, with simple marks beside them. The pay button copy stays. |
| `/radar` | Hopper, Zalando, Wise | Current appointment, watched range, and status become a calendar block. The lead paragraph shortens. The mandate and independence disclosure stay. Dates render in Spanish. |
| `/agencia` | Revolut Business, Whatnot, Dub | Commission prose becomes labeled amount chips. Client rows keep anonymous codes and status badges. |
| Empty, offline, 404 | GoPay, Attio, Hers | One visual, a short title, one line, and the existing recovery action. |
| `/resultado` | Bloom, Apple Health, Pangea | Approved result layout stays. Preparation stays labeled by category. No approval probability is shown. A short next-step rail is added only if it replaces existing next-step copy. |

## Place lists

Colombian municipalities, the island of San Andrés, and non-municipalized areas come from the official DANE DIVIPOLA file for October 2026:

- DANE page: https://www.dane.gov.co/index.php/sistema-estadistico-nacional-sen/normas-y-estandares/nomenclaturas-y-clasificaciones/nomenclaturas/codificacion-de-la-division-politico-administrativa-de-colombia-divipola
- Download used: https://geoportal.dane.gov.co/descargas/divipola/DIVIPOLA_Municipios.xlsx

The list is stored as static JSON and loaded only when a place question opens. Search ignores accents and case. If nothing matches, the visible option is `Usar “<texto>”`. A foreign city stays free text, with a free-text state or province. DS-160 output still transliterates accents through the existing CEAC formatter.
