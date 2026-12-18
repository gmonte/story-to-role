# StoryToRole

StoryToRole helps job seekers produce tailored resumes and cover letters from one profile of their career, written and published by them, following the meu-emprego-novo method. Nothing is invented.

## Profile

**Profile**:
The user's whole career in one Markdown document, `profile_truth.md`, in the meu-emprego-novo method's template; the only source every document is generated from. In Portuguese, "perfil" (the file keeps its name).
_Avoid_: Evidence base, account, relato, career data

**Draft**:
The profile as the user is editing it, autosaved; never read by screening or generation.
_Avoid_: Working copy, unsaved changes

**Published version**:
A numbered, immutable version of the profile the user published; the latest one feeds screening and generation, and each generated document freezes the one it used.
_Avoid_: Official copy, release, snapshot (a snapshot belongs to a generated document)

**Validation**:
The AI quality review of what changed in the draft since the last published version, which the user asks for and pays for; its findings never block publishing.
_Avoid_: Approval, check, audit

**Linter**:
The deterministic check, plain code, that marks in the profile's text whatever breaks the template or its content rules.
_Avoid_: Validator, AI check

**Fix format**:
The linter's on-demand correction of what code can fix with certainty (titles, dates, marks, missing or misplaced sections).
_Avoid_: Auto-fix by AI, cleanup

**Figure mark**:
The bracketed origin after a figure in the profile: `[medido]`, `[estimado]`, `[sem número]` or `[a confirmar]`; only `[medido]` figures reach generated documents.
_Avoid_: Tag, label, confidence

**Suggestion**:
A change to the profile proposed by the agent, an import, a validation or an application, shown in place until the user accepts or rejects it.
_Avoid_: Draft fact, proposal, edit

**Profile agent**:
The AI the user talks to about a passage of their profile; it interviews per the method and changes the profile only through suggestions.
_Avoid_: Interviewer, career chat, orchestrator

**Document agent**:
The AI the user talks to about one generated document (a resume or a cover letter), with the profile version it froze in view and what the user answered and chose for that opening (gap answers, instructions, and for a letter the story, motivation and company facts); it changes the document only through suggestions, grounded on the profile and on what the user asks. There is one per document and no agent for the opening itself.
_Avoid_: Resume chat, editor assistant

**Experience**:
One position in the profile's Experience section, titled `### Company — Title (YYYY-MM to YYYY-MM)`, with context, responsibilities, tools, results and what the user did not do.
_Avoid_: Job, role, account

**Project**:
An entry of the profile's optional Projects section, titled `### Name (YYYY-MM to YYYY-MM)`: personal or side work that is not a position (a solo product, an open-source library), with an optional role, the experience's fields where they fit and an optional link; printed in a resume's Projects section right after the experiences, never as a job. In Portuguese, "projeto" (section "Projetos").
_Avoid_: Side gig, portfolio item, position

**Credential**:
An education, certification or language line of the profile, in the template's format.
_Avoid_: Qualification, certificate, diploma

**Locked fact**:
An employer, title or date of an experience that code prevents the AI from altering in any generated text.
_Avoid_: Fixed field, protected field

**Condition**:
A requirement of an opening that is a term of the job, not a skill (work model, schedule or availability, location, travel, contract type, start date, salary). The user answers it with how they stand: meets it, doesn't but it is not a blocker, or it is a blocker.
_Avoid_: Soft requirement

**Known gap**:
Something the user does not have or has not done, stated in the profile (in an experience's "what I did not do" or in Known gaps); it counts as a gap, never as coverage.
_Avoid_: Weakness, missing skill

**Communication rule**:
A line of the profile's Communication rules: something that must never appear ("never include") or never be claimed ("never claim") in what is generated; applied in code.
_Avoid_: Sensitive item, privacy setting, secret

**Translations dictionary**:
The optional lines of the profile's Communication rules, one per output language ("Em inglês:" in a Portuguese profile, "In Portuguese:" in an English one), whose entries (`original → translation`) say how a document in that language prints a field code copies from the profile: an employer and its note, a title, a degree and its institution, a certification, the city line. Applied in code, whole field and exact; language names and levels are translated by a built-in dictionary without it. In Portuguese, "dicionário de traduções".
_Avoid_: Localization table, glossary, machine translation

**Job preferences**:
The user's separate document with work model, locations, salary range, excluded companies and sectors, and discard rules; read only by screening.
_Avoid_: Excluded jobs list, filters, settings

## Writing style

**Style profile**:
How the user writes, extracted from their own samples and approved by them, applied to every generation.
_Avoid_: Voice, persona, writing template

**Tone**:
A per-document adjustment on top of the style profile (formal, direct, warm, technical) that changes form, never facts.
_Avoid_: Style, mood

## Openings and applications

**Opening**:
A target the user may apply to at one company: a posted vacancy, or a company the user wants to approach even with no vacancy open. Analyzed when added, or registered not analyzed (no credits) and analyzed later.
_Avoid_: Job, vacancy, role, posting, target, external application

**Application**:
The user's pursuit of one opening, which starts when its first document is generated or copied, or when the user marks the opening as applied or moves its status without any document, and closes hired, rejected, withdrawn or with no response.
_Avoid_: Candidacy, job, tracker entry

**Event**:
A dated entry on an application's timeline ("HR interview on Nov 20"), recorded instead of adding statuses.
_Avoid_: Step, stage, activity

**Milestone**:
A date in an opening's life shown on the calendar: the opening added, applied, a status change or a dated note, or a projected one (the follow-up reminder, the day it would turn "No response").
_Avoid_: Calendar event, deadline

**Fit check**:
The method's screening, run automatically when an opening is added and shown as a hint: a high, medium or low band, each requirement backed by a profile passage or listed as a gap.
_Avoid_: Fit score, match, assessment

**Coverage review**:
The report that comes with every generated document, checked against the profile version it froze: code checks that point out and never block (the PDF asks for “Generate PDF anyway”), then strong and partial coverage, gaps not invented and inconsistencies.
_Avoid_: Quality report, score, audit

**Generation settings**:
The user's defaults for bullets per experience, what counts as recent or very old, and document length, shown as a prefilled form at each generation and enforced in code.
_Avoid_: Template, preferences

**Review round**:
One coverage review and edit pass over a generated document during generation; the user picks how many rounds to allow.
_Avoid_: Iteration, revision, pass

**ATS check**:
A literal comparison of a generated resume against an opening's keywords, as an applicant tracking system would read it.
_Avoid_: ATS score, keyword score, match rate

**Application instructions**:
Free-text statements the user adds for one application's generation only; each point may become a suggestion in the profile.
_Avoid_: Extra prompt, custom prompt, notes

**Outdated**:
The state of a document whose source changed after it was produced: a version behind another version of the same document, or a cover letter whose resume got a new snapshot.
_Avoid_: Stale, out of sync, dirty

**Output language**:
The language a generated resume or cover letter is written in, chosen by the user for each generation.
_Avoid_: Target language, resume language

**Document**:
A resume or a cover letter, either belonging to one application (at most one of each) or kept in the library.
_Avoid_: Artifact, file, output

**Version**:
The line of snapshots of one document in one output language; a document may hold several, even in the same language, and each version's latest snapshot is the official one.
_Avoid_: Branch, language version, variant, copy

**Library document**:
A resume or cover letter with no company behind it, kept in the library and titled by its required focus.
_Avoid_: General document, generic resume, master resume, template

**LinkedIn text**:
The user's one LinkedIn document, on its own page: the headline, the About, each experience's and project's text, the education with an optional description, the certifications and the languages, generated from the profile for the user to copy; nothing is ever sent to LinkedIn.
_Avoid_: LinkedIn profile (that is LinkedIn's), LinkedIn document, LinkedIn resume

**Headline option**:
One of the headlines the AI writes for the LinkedIn text, at most 220 characters; the user chooses one, and only the chosen one is copied and checked.

**LinkedIn step**:
One section of the guided LinkedIn flow (Goal, Headline, About, Experiences, Projects, Education, Certifications and languages): its questions, then that section written alone.

**LinkedIn instruction**:
A point from the user's answers in a LinkedIn step, kept with the LinkedIn document and cited by its writer like a profile line; it reaches the profile only as a suggestion the user accepts and publishes.
_Avoid_: Tagline, title line (that is a resume's)

**Snapshot**:
An immutable copy of a generated document's content at one point in its version's history.
_Avoid_: Commit, revision, draft; the interface calls it a change

**Language sync**:
Carrying the changes of one version into another version of the same document, preserving the target's own edits.
_Avoid_: Translation update, merge

**Locked-fact override**:
A different employer, title or dates for one experience that the user declares for a single application, which code then enforces there.
_Avoid_: Exception, custom title

**Adaptation**:
A snapshot that rewrites a generated document in another output language from the latest snapshot of another version, keeping its profile passages and adding no new fact.
_Avoid_: Translation, localization

**Company fact**:
A fact about a company found by web research for one application, kept with its source and used only once the user approves it.
_Avoid_: Company data, insight

**Career direction**:
What the user wants from their next role, kept in the profile under Professional identity; a motivation interview can suggest additions.
_Avoid_: Career goal, preference, objective, wish

**Motivation interview**:
The short conversation, within an application, about why the user wants that opening.
_Avoid_: Cover letter interview, questionnaire

## Sources and languages

**Truth file**:
A document the user already keeps with their own career facts, imported like a resume: its content and its "do not include" rules become suggestions in the profile.
_Avoid_: Profile file, about me, bio

**Hiring interview**:
An interview an employer holds with the user during an application; StoryToRole does not prepare users for it in the MVP.
_Avoid_: Interview (unqualified), interview prep

**Interface language**:
The language the app's screens are shown in, set independently of every other language.
_Avoid_: Locale, app language

**Application override**:
An exception to a communication rule that applies to a single application only.
_Avoid_: Per-job override, exception rule

## AI providers

**Provider package**:
A certified mapping of every AI role in the pipeline to one provider's models.
_Avoid_: Model list, preset, integration

**Default provider**:
The provider whose package StoryToRole's key uses for every user without an assigned provider, chosen by the admin.
_Avoid_: Global provider, system model

**Assigned provider**:
The provider the admin set for one user, used instead of the default provider for the calls StoryToRole pays for.
_Avoid_: Per-user provider, provider override

**Active key**:
The one of a user's own keys that pays for their key-funded calls, chosen by the user when they saved keys from more than one provider.
_Avoid_: Primary key, selected key, current key

## Plans and usage

**Plan**:
What a user is entitled to use: Free, the credit subscription, the own-key subscription, or the courtesy plan.
_Avoid_: Tier, package

**Credit subscription**:
The subscription whose monthly credits pay for the AI (pt-BR “Assinatura com créditos”).
_Avoid_: Pro plan, AI-included plan

**Own-key subscription**:
The cheaper subscription that pays for the platform only, its AI paid by the user's own key (pt-BR “Assinatura com chave própria”).
_Avoid_: BYOK plan, key funding plan

**AI funding**:
Who pays for a user's AI calls: StoryToRole credits or the user's own key from a certified provider.
_Avoid_: Billing mode

**Courtesy plan**:
One of the two subscriptions granted by the owner to a user without payment: a credit courtesy (the credit subscription's monthly credits) or an own-key courtesy (the user's key pays); a credit courtesy with a key saved works as an own-key one.
_Avoid_: Free upgrade, comp, gift

**Credit**:
The unit every AI action is paid in; plans and packs grant credits, and each action costs a known number of them.
_Avoid_: Token, point, coin

**Credit reserve**:
Credits held back for the step the user came for, so that earlier steps cannot consume them.
_Avoid_: Hold, buffer

**Monthly credits**:
The credits a subscription grants each billing month, which expire at the end of that month.
_Avoid_: Usage allowance, quota, budget

**Welcome credits**:
Credits granted once to every new account, which never expire.
_Avoid_: Trial credits, bonus

**Credit equivalent**:
What an operation not paid with the user's credits (paid by their own key or by StoryToRole) would have cost in credits.
_Avoid_: Estimated cost, virtual credits

**Usage statement**:
The list of a user's AI operations, each with who paid for it, its tokens and its credits.
_Avoid_: History, log, report
