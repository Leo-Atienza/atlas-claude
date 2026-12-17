#!/usr/bin/env bash
# ghost skill sweep, v3.4
#
# Sweeps:
#   1. dash sweep        Hard Rules 1 to 3. Always runs. Blocking.
#      invisible sweep   zero-width characters, BOM mid-text, soft hyphen, NBSP and narrow spaces,
#                        Unicode tag characters. Always runs on the raw file (code included). Blocking.
#   2. structural sweep  Tier A and Tier B patterns from anti-patterns.md. Warns by default;
#                        Tier A hits fail the exit code under --strict. Some families switch
#                        on or off by kind (email and message vs everything else).
#   3. jargon sweep      formal words with a plain twin (anti-patterns.md B7). Warns only.
#   4. reader words      --terms FILE: project words the reader doesn't use. Fail under --strict.
#   5. metrics           metrics.py: opener repeats, contractions in emails, length limits, and
#                        with --source a source diff (length, kept/edited/new sentences, voice
#                        drift, facts added and dropped).
#
# Usage:
#   bash verify.sh                          dash sweep on this skill's own *.md files
#   bash verify.sh [options] FILE...        every sweep on delivered files
#   bash verify.sh [options] --source SRC OUT
#
# Options:
#   --strict        Tier A hits, reader words, and metric A findings fail too (env GHOST_STRICT=1)
#   --kind K        email | message | personal | doc (env GHOST_KIND). Default auto: a greeting
#                   or sign-off line makes it an email, "Hi Name, ..." on line one a message.
#   --terms FILE    reader-word glossary, one "term|what the reader says" per line (env GHOST_TERMS)
#   --source SRC    compare OUT with the text it came from (exactly one OUT file)
#   --voice         with --source: SRC is the user's own draft. Wording already in SRC is theirs
#                   and doesn't count, and drift from their sentences fails under --strict.
#   --shorter       with --source: fail unless OUT keeps 60 percent of the SRC words or less
#                   (cut mode: a read-once rewrite, or a "shorter" redo against the last version).
#                   On by default for a --source rewrite of kind doc, unless --voice, --keep,
#                   or --not-longer is given.
#   --keep          with --source: keep mode (a reference doc, a timed script). No default
#                   --shorter, and "kept from source" only warns.
#   --not-longer    with --source: fail if OUT has more words than SRC
#   --max-words N   fail if OUT has more than N words (kind message without --voice defaults
#                   to a 100-word warning that fails under --strict)
#   --max-chars N   fail if OUT has more than N characters
#   --formal        the user asked for a formal register: skip the email contraction check
#   GHOST_ALL=1     run every sweep on the skill's own docs (noisy by design: anti-patterns.md
#                   lists every pattern)
#
# Exit code: 0 clean, 1 defect, 2 usage or environment error.
#
# A clean run means no known pattern was found. It can't judge tone, length, or fit for the
# reader, so report it as "pattern scan clean", never as a quality verdict.
#
# Filters applied before scanning (the documented exceptions in SKILL.md): fenced code blocks,
# lines labeled Before:/After:/Better:, inline-code spans, URLs. Curly apostrophes become
# straight so "isn’t" matches "isn't".
#
# Needs a grep that understands \b in -E mode (GNU grep: Linux, WSL, Git Bash). On stock macOS
# the script looks for Homebrew's ggrep (brew install grep). Metrics need python3 (3.6+).
# Works on bash 3.2+.

set -u

GREP=grep
if ! printf 'a b\n' | grep -Eq '\ba\b' 2>/dev/null; then
  if command -v ggrep >/dev/null 2>&1 && printf 'a b\n' | ggrep -Eq '\ba\b' 2>/dev/null; then
    GREP=ggrep
  else
    echo "verify.sh: this grep does not support \\b in -E mode. Install GNU grep (macOS: brew install grep) and rerun." >&2
    exit 2
  fi
fi

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() { sed -n '2,55p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

strict="${GHOST_STRICT:-0}"
kind_opt="${GHOST_KIND:-auto}"
terms="${GHOST_TERMS:-}"
source_file=""
voice=0
shorter=0
not_longer=0
keep=0
max_words=""
max_chars=""
formal=0
files=()

while [ "$#" -gt 0 ]; do
  case "$1" in
    --strict) strict=1; shift ;;
    --kind) kind_opt="${2:-}"; shift 2 ;;
    --terms) terms="${2:-}"; shift 2 ;;
    --source) source_file="${2:-}"; shift 2 ;;
    --voice) voice=1; shift ;;
    --shorter) shorter=1; shift ;;
    --not-longer) not_longer=1; shift ;;
    --keep) keep=1; shift ;;
    --max-words) max_words="${2:-}"; shift 2 ;;
    --max-chars) max_chars="${2:-}"; shift 2 ;;
    --formal) formal=1; shift ;;
    -h|--help) usage; exit 0 ;;
    --) shift; while [ "$#" -gt 0 ]; do files+=("$1"); shift; done ;;
    -*) echo "verify.sh: unknown option $1 (try --help)" >&2; exit 2 ;;
    *) files+=("$1"); shift ;;
  esac
done

case "$kind_opt" in auto|email|message|personal|doc) ;; *) echo "verify.sh: --kind must be email, message, personal, doc, or auto" >&2; exit 2 ;; esac
if [ -n "$terms" ] && [ ! -f "$terms" ]; then echo "verify.sh: terms file not found: $terms" >&2; exit 2; fi
if [ -n "$source_file" ]; then
  [ -f "$source_file" ] || { echo "verify.sh: source file not found: $source_file" >&2; exit 2; }
  [ "${#files[@]}" -eq 1 ] || { echo "verify.sh: --source takes exactly one output file" >&2; exit 2; }
fi
if [ -z "$source_file" ] && { [ "$voice" -eq 1 ] || [ "$shorter" -eq 1 ] || [ "$not_longer" -eq 1 ] || [ "$keep" -eq 1 ]; }; then
  echo "verify.sh: --voice, --shorter, --not-longer, and --keep need --source" >&2; exit 2
fi
if [ "$keep" -eq 1 ] && [ "$shorter" -eq 1 ]; then
  echo "verify.sh: --keep and --shorter contradict each other" >&2; exit 2
fi
for n in "$max_words" "$max_chars"; do
  case "$n" in ''|*[!0-9]*) [ -n "$n" ] && { echo "verify.sh: limits must be whole numbers" >&2; exit 2; } ;; esac
done

self_sweep=0
if [ "${#files[@]}" -eq 0 ]; then
  while IFS= read -r line; do files+=("$line"); done < <(find "$here" -maxdepth 1 -name '*.md' | sort)
  self_sweep=1
fi

run_structural=1
run_jargon=1
run_metrics=1
if [ "$self_sweep" -eq 1 ] && [ "${GHOST_ALL:-0}" != "1" ]; then
  run_structural=0
  run_jargon=0
fi
[ "$self_sweep" -eq 1 ] && run_metrics=0

PY=""
if [ "$run_metrics" -eq 1 ]; then
  if command -v python3 >/dev/null 2>&1 && python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 6) else 1)' 2>/dev/null; then
    PY=python3
  elif [ -n "$source_file" ] || [ -n "$max_words" ] || [ -n "$max_chars" ]; then
    echo "verify.sh: --source and length limits need python3 (3.6+)" >&2; exit 2
  fi
fi

tmpdir="$(mktemp -d "${TMPDIR:-/tmp}/ghost.XXXXXX")" || exit 2
trap 'rm -rf "$tmpdir"' EXIT

filter() {
  awk 'BEGIN{f=0} /^[[:space:]]*```/{f=!f; next} !f{print}' "$1" \
    | sed -E '/^[[:space:]]*(Before|After|Better)( \([^)]*\))?:/d' \
    | sed -E 's/`[^`]*`//g' \
    | sed -E 's#(https?|ftp)://[^[:space:])>]+##g' \
    | sed "s/’/'/g; s/‘/'/g"
}

detect_kind() {
  local body
  body="$(grep -v '^[[:space:]]*$' "$1")"
  if printf '%s\n' "$body" | head -n 3 | "$GREP" -Eiq '^[[:space:]]*(subject:|(hi|hello|hey|dear|good (morning|afternoon|day|evening))\b[^.!?]{0,60}[,!]?[[:space:]]*$)'; then
    echo email; return
  fi
  if printf '%s\n' "$body" | tail -n 4 | "$GREP" -Eiq '^[[:space:]]*(thanks|thank you|many thanks|best|best regards|kind regards|warm regards|regards|sincerely|cheers|warmly|all the best|talk soon|take care)[,.!]?[[:space:]]*$'; then
    echo email; return
  fi
  if printf '%s\n' "$body" | head -n 1 | "$GREP" -Eq '^[[:space:]]*(Hi|Hey|Hello) [A-Z][A-Za-z]+, '; then
    echo message; return
  fi
  echo doc
}

# ---------------------------------------------------------------------------
# Pattern tables. POSIX ERE, matched case-insensitively with grep -Ei.
# Each entry: "label|pattern". Labels map to sections in anti-patterns.md.
# ---------------------------------------------------------------------------

tier_a=(
  "A2 contrastive negation|\b(it's not|it is not|that's not|this is not|this isn't|it isn't|isn't|is not|wasn't|was not|aren't|are not|doesn't|does not|not)[[:space:]]+(just|only|merely|simply|about)[[:space:]]+(a|an|the|about|that|how|what|whether)\b"
  "A2 contrastive negation|\b(the answer|the question|the point|the problem|the issue|the goal|this|it|that)[[:space:]]+(isn't|is not|wasn't)[[:space:]]+(about|the|a|an|that|what)\b.*\b(it's|it is|it means|but)\b"
  "A2 contrastive negation|(^|[.!?][[:space:]]+)Not[[:space:]]+[a-z].*[.!?][[:space:]]+(It's|It is|It means|This is|That's|They're)\b"
  "A2 contrastive negation|\b(stops being|starts being|isn't the problem|is the problem\.|rather than [a-z ]+, (it|this|we))\b"
  "A2 contrastive negation|\b(rather than (simply|just|merely)|(is|are|was|were|it's|that's) (so |much )?more than (just|simply|merely|only) (a|an|the))\b"
  "A3 chatbot residue|\b(great question|as an ai|here's (a|the|your) (draft|version|rewrite|revised|cleaner|polished|updated)|i've (rewritten|revised|tightened|polished|cleaned up|reworked) (this|it|your (draft|text|email|message|post|answer))|this version (keeps|emphasizes|focuses|uses|reads)|note that i've|you're absolutely right)\b"
  "A4 self-narration|\b(worth (noting|saying|flagging|calling out|mentioning)|to be (direct|honest|clear|fair|blunt)|i'll be (direct|honest|blunt)|i want to be (clear|honest)|let me be clear|the (honest|short|real|simple) answer is|straight answer|i'd (gently )?push back|real talk|let's be honest|can we talk about|this matters( because)?|here's why (that|this|it) matters|why [a-z']+( [a-z']+){0,3} matters|what matters here|this difference matters|you're not (alone|imagining|broken|wrong to)|that's not a small thing|full stop\.|i'll say it again)\b"
  "A4 self-narration|(^|[.!?][[:space:]]+)(Honestly|Look|So)[,?][[:space:]]"
  "A5 staged run-up|\b(let's (dive|get into|break this down|explore|unpack|take a look)|without further ado|here's (the thing|the kicker|what you need to know|what i mean|where it gets|the part nobody|what nobody)|picture this|think about it:|let that sink in|read that again|plot twist|the uncomfortable truth|it turns out|now let's look at|the rest of this (section|post|essay|piece) covers|in the next (part|section)|as you can see above|heads up|quick note)\b"
  "A6 closer or fragment drama|\b(that's (the real win|it\. that's the|the whole point)|simple, right\?|and that's it\.|and that's okay\.|the result\? |this unlocks something)"
  "A6 closer or fragment drama|(^|[.!?][[:space:]]+)[A-Z][a-z]+\.[[:space:]]+[A-Z][a-z]+\.[[:space:]]+[A-Z][a-z]+\.([[:space:]]|$)"
  "A7 editorializing aside|\b(it('s| is) (worth|important|crucial|essential|vital) (to )?(not(e|ing)|remember|understand|consider)|it should be noted|needless to say|keep in mind that|bear in mind|one thing to consider|that being said|having said that|with that in mind|all things considered|at the end of the day|when all is said and done|the bottom line is|make no mistake|at its core|the truth is|the reality is|what's interesting is|no discussion of [a-z ]+ is complete)\b"
  "A7 editorializing aside|(^|[.!?][[:space:]]+)(Importantly|Notably|Interestingly|Remarkably|Crucially|Fundamentally|Essentially),"
  "A8 trailing -ing rider|, (highlighting|underscoring|emphasizing|emphasising|reflecting|showcasing|demonstrating|signaling|signalling|ensuring|reinforcing|solidifying|cementing|symbolizing|symbolising|fostering|cultivating|encompassing|contributing to|marking a|shaping the) "
  "A9 inflated significance|\b(stands? as a testament|serves as a testament|a testament to|serves as a reminder|watershed moment|pivotal (moment|role)|plays? a (key|crucial|vital|pivotal|significant) role|(enduring|lasting) legacy|indelible mark|rich cultural heritage|(ever-)?evolving landscape|setting the stage|reflects a broader|part of a broader|the future looks bright|exciting times (ahead|lie ahead)|a step in the right direction|continues to thrive|only time will tell|the journey continues|game.chang(er|ing)|paradigm shift|state.of.the.art|cutting.edge)\b"
  "A9 sales language|\b(nestled|in the heart of|breathtaking|stunning (views?|natural)|must.visit|diverse array|natural beauty|secret sauce|no.brainer|supercharge|turbocharge|level up|unlock (growth|the|your|new))\b"
  "A10 arguing with no one|\b(i'm not saying|this is not to say|this isn't (mainly|only|just|really) about|don't get me wrong|some might say|one might be tempted|a tempting approach|an obvious approach would be|you might think|it would be easy to (just|assume))\b"
  "A11 bold-label list|^[[:space:]]*[-*+][[:space:]]+\*\*[^*]+:\*\*"
  "A11 emoji decorator|^[[:space:]]*([-*+][[:space:]]+)?(✅|🚀|💡|🔥|⚡|👉|✨|🎯|📌|❌|⭐)"
  "A11 arrow decorator|^[[:space:]]*([-*+][[:space:]]+)?(→|➡|⇒)|^#+.*(→|➡|⇒)"
  "A12 knowledge-limit disclaimer|\b(as of my (last|latest)|up to my last training|based on available information|while specific details are (limited|scarce)|not widely documented|not publicly available|in the (provided|available) sources|maintains a low profile|keeps (his|her|their) personal|likely (grew up|studied|began|started)|it is believed that|it appears to have been)\b"
  "A13 setup-reveal pair|(^|[.!?][[:space:]]+)[^.!?]{3,40}[.!?][[:space:]]+(the|that's the|here's the) (problem|catch|gap|trick|twist|kicker|hard part|real issue|real problem|bottleneck) (is|was|lies|sits|shows up)\b|\b(here's|here is) the (catch|problem|twist|trick)\b"
  "A15 transformation bookend|\b(walked in|came in|started( out)?|began|showed up) as\b[^.!?]{0,80}\b(now|today|these days),? i('m| am| have| get)\b"
  "A15 aspirational send-off|\b(anywhere|wherever|everywhere) (i|life) (go|goes|takes me|leads me)\b|\bin school and (in life|beyond|anywhere|everywhere|out of it)\b|\bin (whatever|everything) (i do|comes next|lies ahead)\b|\bfor years to come\b|\b(the|my|this) journey (ahead|continues)\b|\bon this journey\b"
)

# Claude talking to the user. Off for text sent as the user (email, message, personal):
# "Please let me know if you need anything else" is the user's courtesy, not chatbot residue.
tier_a_chat=(
  "A3 chat closer|\b(certainly|of course|absolutely)!|\b(i'd be happy to|i'd be glad to|i hope this helps|hope this helps|let me know if|feel free to|please don't hesitate|would you like me to|want me to|shall i|you're right to|as requested|thank you for sharing|thanks for providing)\b"
)

# Sent as the user (email, message). anti-patterns.md A14.
tier_a_sent=(
  "A14 document as the subject|(^|[.!?][[:space:]]+)(it|this|the (attached |enclosed )?(proposal|document|report|plan|email|letter|file|deck|summary|form))[[:space:]]+(asks|outlines|details|describes|explains|highlights|proposes|aims|seeks|requests|presents|summarizes|summarises)\b"
  "A14 attached-is opener|\b(attached (is|are|you will find|you'll find)|please find (attached|enclosed)|enclosed (is|are|please find))\b"
  "A14 written connector|\b(though we understand|although we understand|if it would help)\b|\b(i am|i'm) writing (to|this email to) (express|inform)\b"
)

# Triad detector: at least two of the three words must carry a clearly adjectival suffix.
ADJ='(ive|able|ible|ful|ous|less|ic)'
ADJ_WIDE='(ive|able|ible|ful|ous|less|ic|ing|ed|al|ant|ent)'

tier_b=(
  "B1 forced triad (adjective string)|\b[a-z]{3,}${ADJ},[[:space:]]+[a-z]{3,}${ADJ},?[[:space:]]+and[[:space:]]+[a-z]{3,}${ADJ_WIDE}\b|\b[a-z]{3,}${ADJ},[[:space:]]+[a-z]{3,}${ADJ_WIDE},?[[:space:]]+and[[:space:]]+[a-z]{3,}${ADJ}\b|\b[a-z]{3,}${ADJ_WIDE},[[:space:]]+[a-z]{3,}${ADJ},?[[:space:]]+and[[:space:]]+[a-z]{3,}${ADJ}\b"
  "B2 stacked qualifiers or hedged balance|\b(could potentially|might arguably|may potentially|it's also possible|to be fair|in some cases it may|while (there are|it's true that|challenges)|both sides|strike a balance|whether you're a)\b"
  "B3 passive or false agency|\b(it (has been|is) (found|believed|recommended|said|thought|argued) that|it can be seen|it was decided|changes were made|mistakes were made|action needs to be taken|the (decision|answer|solution) emerge[sd]|the culture shifts|the data tells us|the market rewards|a bet lives or dies)\b"
  "B4 copula avoidance|\b((serves|stands|functions|operates|acts) as (a|an|the)|boasts (a|an|the|over|more)|features (a|an|the)|refers to (a|an|the) (process|practice|concept|term))\b"
  "B5 vague association or borrowed authority|\b(experts|studies|research|researchers|observers|critics|many|industry reports?|some people|scholars) (say|says|show|shows|suggest|suggests|argue|agree|believe|have noted|note|point out)\b|\b(associated with|in association with|connected to|in connection with|linked to|tied to) (the )?(leadership|management|development|founding|creation|success)\b|\bactive social media presence\b"
  "B6 legacy AI word|\b(delv(e|es|ed|ing)|tapestry|multifaceted|meticulous(ly)?|underscor(e|es|ed|ing)|showcas(e|es|ed|ing)|intricate|intricacies|pivotal|holistic|myriad|plethora|seamless(ly)?|transformative|groundbreaking|unprecedented|synerg(y|ies|istic)|leverag(e|es|ed|ing)|harness(es|ed|ing)?|foster(s|ed|ing)?|bolster(s|ed|ing)?|elevat(e|es|ed|ing)|empower(s|ed|ing)?|streamlin(e|es|ed|ing)|vibrant|nuanced|foundational|comprehensive|robust)\b"
  "B6 2026 AI word (figurative use)|\b(quietly (building|dominating|transforming|shaping|becoming|growing)|the quiet (truth|power|work)|(a|the|this) shift (in|towards?|from)|represents a shift|(message|point|idea|it|this|that) lands\b|shapes (how|the (future|conversation|way))|sends? a (clear |strong )?signal|do the work|the real work|what actually (happens|matters)|small wins compound|built different|earn(ed|s)? the right to|pulls? (its|their) weight|this holds up)\b"
  "B8 rhythm (parallel contrasts or reader tic)|\byou see,|\bnot [a-z]+, but [a-z]+\. not [a-z]+, but\b"
  "B9 dramatic colon or scare quotes|\b(here's the truth:|the answer is simple:|the secret is simple:|it comes down to this:)"
  "B10 opener cliche or sweeping range|\b(in today's (fast.paced|digital|modern|competitive|ever.changing) world|in an era (of|where)|in the (ever.)?evolving (world|landscape) of|now more than ever|in recent years,|whether you're (a|an) [a-z]+ or (a|an)|from startups to enterprises|from (beginners|novices) to (experts|pros)|think of it (like|as)|imagine if|it's like [a-z ]+, but for)\b"
  "B10 colloquial slop|\b(deep dive|dive deep|lean into|double down|circle back|move the needle|low.hanging fruit|at scale|game plan)\b"
  "B10 added idiom|\b((is|was|are|were|'s) a wash|a mixed bag|hit or miss|a moving target|(a lot of|many|several|the|so many) moving parts|under the hood|in the weeds|off the table|took a (big |real )?hit|hit a wall|a big ask|a heavy lift|long story short|when push comes to shove|boils? down to|the devil is in the details|no silver bullet|not rocket science|back to the drawing board|bang for (the|your) buck|climb(s|ed|ing)? the (corporate )?ladder|hit(s|ting)? the ground running|touch(ing)? base|wear(s|ing)? (many|a lot of) hats|go(es|ing)? the extra mile|went the extra mile|on the same page|win.win)\b"
  "B11 summary ending or heading echo|(^|[.!?][[:space:]]+)(in conclusion|in summary|to summari[sz]e|all in all|to sum up|in closing)\b|(^|[.!?][[:space:]]+)(Overall|Ultimately),"
  "B11 self-describing layout|\b(the (table|list|chart|diagram|steps|sections?) below (shows?|compares?|lists?|covers?|explains?|outlines?|walks)|below (is|are) (a|an|the) (breakdown|summary|list|table|overview)|this (section|document|guide|page|post|email|message|answer|reply) (covers|explains|outlines|walks (you )?through|describes|will (cover|explain|walk|show)))\b"
  "B11 diff-anchored writing|\b(was added to replace|replaces the (previous|old) (approach|version|implementation)|previously,? (this|the|we) (used|did|had|was)|instead of the old)\b"
)

# Sent as the user (email, message). anti-patterns.md B12.
tier_b_sent=(
  "B12 stock email courtesy|\b(your time and (support|consideration|attention)|thank you for your time and|your continued support|your understanding and cooperation|(hope|hoping) (this|my) (email|message|note) finds you|should you (have|require|need)|at your earliest convenience|(do not|don't) hesitate|kindly|please be advised|as per (our|your))\b"
)

jargon=(
  "utili[sz]e|utili[sz]es|utili[sz]ing|utili[sz]ation"
  "prior to"
  "subsequent to|subsequently"
  "in order to"
  "due to the fact that|owing to the fact"
  "in the event that"
  "approximately"
  "sufficient(ly)?|insufficient"
  "numerous"
  "individuals"
  "commenc(e|es|ed|ing)|initiat(e|es|ed|ing)"
  "terminat(e|es|ed|ing)|ceas(e|es|ed|ing)"
  "endeavo(u)?r(s|ed|ing)?"
  "ascertain(s|ed|ing)?"
  "facilitat(e|es|ed|ing)"
  "implement(s|ed|ing|ation)?"
  "additional(ly)?"
  "regarding|with regard to|in relation to|in regards to"
  "at this point in time|at the present time"
  "a number of"
  "the majority of"
  "in close proximity"
  "on a (daily|weekly|monthly|regular) basis"
  "has the ability to|have the ability to|is able to|are able to"
  "it is necessary (that|to)"
  "in spite of the fact that|notwithstanding"
  "for the purpose of"
  "moreover|furthermore"
  "\bthus\b|\bhence\b|\btherefore\b"
  "\bin the process of\b"
  # Buried verbs: the action hides in a noun. Federal Plain Language Guidelines (public domain).
  "(conduct(s|ed|ing)?|perform(s|ed|ing)?|carr(y|ies|ied|ying) out|undert(ake|akes|aking|ook|aken)) an? ([a-z]+(tion|sion|ment|sis)|review|study|survey|audit|check) of"
  "mak(e|es|ing) a decision|made a decision"
  "provid(e|es|ed|ing) assistance"
  "(give|gives|giving|gave|given) consideration to"
  "mak(e|es|ing) an? (attempt|effort) to|made an? (attempt|effort) to"
  "(is|are|was|were) in need of"
)

# ---------------------------------------------------------------------------

src_flat=""
src_filtered_file=""
if [ -n "$source_file" ]; then
  src_filtered_file="$tmpdir/src.txt"
  filter "$source_file" > "$src_filtered_file"
  src_flat=" $(tr '[:upper:]' '[:lower:]' < "$src_filtered_file" | tr -s '[:space:]' ' ') "
fi

# Characters you can't see. They ride along from copy-paste and some AI tools, break search
# and form fields, and look like tampering when found. Never wanted in a draft. Byte escapes
# keep this file ASCII and bash 3.2 safe; matched as bytes (LC_ALL=C) on the raw file.
# Idea from Jakeschincariol/linkedin-agent-skill's humanizer (MIT), 2026-10-19.
invisible=(
  "zero-width space U+200B|"$'\xe2\x80\x8b'
  "zero-width non-joiner U+200C|"$'\xe2\x80\x8c'
  "zero-width joiner U+200D|"$'\xe2\x80\x8d'
  "word joiner U+2060|"$'\xe2\x81\xa0'
  "byte order mark U+FEFF|"$'\xef\xbb\xbf'
  "soft hyphen U+00AD|"$'\xc2\xad'
  "no-break space U+00A0|"$'\xc2\xa0'
  "narrow no-break space U+202F|"$'\xe2\x80\xaf'
  "Unicode tag character U+E00xx|"$'\xf3\xa0\x80'
  "Unicode tag character U+E00xx|"$'\xf3\xa0\x81'
)
bom=$'\xef\xbb\xbf'

status=0
tot_dash=0; tot_inv=0; tot_a=0; tot_b=0; tot_j=0; tot_r=0; tot_ma=0; tot_mb=0; tot_fail=0
metrics_skipped=0

for f in "${files[@]}"; do
  if [ ! -f "$f" ]; then
    echo "skip: $f (not a file)"
    continue
  fi

  filtered="$(filter "$f")"
  kind="$kind_opt"
  [ "$kind" = "auto" ] && kind="$(detect_kind "$f")"
  sent_as_user=0
  case "$kind" in email|message|personal) sent_as_user=1 ;; esac

  words="$(printf '%s\n' "$filtered" | wc -w | tr -d ' ')"
  emcount="$(printf '%s\n' "$filtered" | "$GREP" -o "—" | wc -l | tr -d ' ')"
  if [ "$words" -gt 0 ]; then
    density="$(awk -v e="$emcount" -v w="$words" 'BEGIN{printf "%.2f", (e/w)*1000}')"
  else
    density="0.00"
  fi

  dash_hits=0; a_hits=0; b_hits=0; j_hits=0; r_hits=0; ma=0; mb=0; mfail=0; kept_src=0

  # $1 label, $2 pattern, $3 mode (F fixed / E ere), $4 counter, $5 1 = wording already in a
  # --voice source is the user's own and doesn't count
  check() {
    local label="$1" pattern="$2" mode="$3" counter="$4" suppress="${5:-0}" found n
    if [ "$mode" = "F" ]; then
      found="$(printf '%s\n' "$filtered" | "$GREP" -nF -- "$pattern" | cut -c1-160 || true)"
    else
      # -o prints only the matched fragment so long paragraphs stay readable: "12:prior to"
      found="$(printf '%s\n' "$filtered" | "$GREP" -nEio -- "$pattern" 2>/dev/null | cut -c1-160 || true)"
    fi
    if [ -n "$found" ] && [ "$suppress" = "1" ] && [ "$voice" -eq 1 ] && [ -n "$src_flat" ]; then
      local keep="" ln frag fl
      while IFS= read -r ln; do
        [ -z "$ln" ] && continue
        frag="${ln#*:}"
        fl="$(printf '%s' "$frag" | tr '[:upper:]' '[:lower:]' | tr -s '[:space:]' ' ')"
        case "$src_flat" in
          *"$fl"*) kept_src=$((kept_src + 1)) ;;
          *) keep="${keep}${ln}"$'\n' ;;
        esac
      done <<< "$found"
      found="$(printf '%s' "$keep" | sed '/^$/d')"
    fi
    if [ -n "$found" ]; then
      echo "  [$label]"
      printf '%s\n' "$found" | sed 's/^/    /'
      n="$(printf '%s\n' "$found" | wc -l | tr -d ' ')"
      case "$counter" in
        dash) dash_hits=$((dash_hits + n)) ;;
        a)    a_hits=$((a_hits + n)) ;;
        b)    b_hits=$((b_hits + n)) ;;
        j)    j_hits=$((j_hits + n)) ;;
        r)    r_hits=$((r_hits + n)) ;;
      esac
    fi
  }

  echo "== $f ==  (kind: $kind; ${words} words, ${emcount} em dashes, ${density} per 1,000 words; human baseline 3.23, Claude default 11.05)"

  echo "-- dash sweep (blocking)"
  check "em dash (U+2014)" "—"                       F dash
  check "en dash (U+2013)" "–"                       F dash
  check "double hyphen"    "[a-zA-Z] -- [a-zA-Z]"    E dash
  check "spaced hyphen"    "[a-zA-Z] - [a-zA-Z]"     E dash
  [ "$dash_hits" -eq 0 ] && echo "  clean"

  echo "-- invisible sweep (blocking)"
  inv_hits=0
  # A BOM at the very start is file encoding, not text: drop it before scanning.
  raw="$(LC_ALL=C sed "1s/^$bom//" "$f")"
  for entry in "${invisible[@]}"; do
    lines="$(printf '%s\n' "$raw" | LC_ALL=C "$GREP" -nF -- "${entry#*|}" | cut -d: -f1 | tr '\n' ' ' || true)"
    if [ -n "$lines" ]; then
      echo "  [${entry%%|*}] line(s): $lines"
      inv_hits=$((inv_hits + $(printf '%s' "$lines" | wc -w | tr -d ' ')))
    fi
  done
  [ "$inv_hits" -eq 0 ] && echo "  clean"

  if [ "$run_structural" -eq 1 ]; then
    echo "-- structural sweep, Tier A (act on one sighting)"
    for entry in "${tier_a[@]}"; do
      check "${entry%%|*}" "${entry#*|}" E a 1
    done
    if [ "$sent_as_user" -eq 0 ]; then
      for entry in "${tier_a_chat[@]}"; do check "${entry%%|*}" "${entry#*|}" E a 1; done
    fi
    if [ "$kind" = "email" ] || [ "$kind" = "message" ]; then
      for entry in "${tier_a_sent[@]}"; do check "${entry%%|*}" "${entry#*|}" E a 1; done
    fi
    [ "$a_hits" -eq 0 ] && echo "  clean"

    echo "-- structural sweep, Tier B (weak alone)"
    for entry in "${tier_b[@]}"; do
      check "${entry%%|*}" "${entry#*|}" E b 1
    done
    if [ "$kind" = "email" ] || [ "$kind" = "message" ]; then
      for entry in "${tier_b_sent[@]}"; do check "${entry%%|*}" "${entry#*|}" E b 1; done
    fi
    [ "$b_hits" -eq 0 ] && echo "  clean"
  fi

  if [ "$run_jargon" -eq 1 ]; then
    echo "-- jargon sweep (formal word with a plain twin, anti-patterns.md B7)"
    for pat in "${jargon[@]}"; do
      check "jargon" "\b($pat)\b" E j 1
    done
    [ "$j_hits" -eq 0 ] && echo "  clean"
  fi

  if [ -n "$terms" ] && [ "$self_sweep" -eq 0 ]; then
    echo "-- reader words ($terms)"
    while IFS= read -r tline || [ -n "$tline" ]; do
      case "$tline" in ''|'#'*) continue ;; esac
      term="${tline%%|*}"
      plain=""
      [ "$tline" != "$term" ] && plain="${tline#*|}"
      term="$(printf '%s' "$term" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
      [ -z "$term" ] && continue
      esc="$(printf '%s' "$term" | sed -e 's/[][\.*^$+?(){}|/]/\\&/g')"
      label="R reader word: $term"
      [ -n "$plain" ] && label="$label (reader says: $plain)"
      check "$label" "\b(${esc})(s|es)?\b" E r 0
    done < "$terms"
    [ "$r_hits" -eq 0 ] && echo "  clean"
  fi

  if [ "$voice" -eq 1 ] && [ "$kept_src" -gt 0 ]; then
    echo "-- $kept_src pattern hit(s) skipped: the wording is already in the user's draft"
  fi

  if [ "$run_metrics" -eq 1 ]; then
    if [ -z "$PY" ]; then
      echo "-- metrics skipped: python3 (3.6+) not found"
      metrics_skipped=1
    else
      printf '%s\n' "$filtered" > "$tmpdir/out.txt"
      margs=(--out "$tmpdir/out.txt" --raw "$f" --kind "$kind")
      [ -n "$source_file" ] && margs+=(--source "$src_filtered_file")
      [ "$voice" -eq 1 ] && margs+=(--voice)
      shorter_eff="$shorter"
      # Cut mode is the default for rewriting a read-once doc: first passes that skipped
      # --shorter kept 66 percent and drew three "shorter" asks.
      if [ -n "$source_file" ] && [ "$kind" = "doc" ] && [ "$shorter" -eq 0 ] && [ "$voice" -eq 0 ] \
         && [ "$keep" -eq 0 ] && [ "$not_longer" -eq 0 ]; then
        shorter_eff=1
        echo "-- cut mode on by default (rewrite of a doc); pass --keep for a reference or a timed script"
      fi
      [ "$shorter_eff" -eq 1 ] && margs+=(--shorter)
      [ "$keep" -eq 1 ] && margs+=(--keep)
      [ "$not_longer" -eq 1 ] && margs+=(--not-longer)
      [ "$formal" -eq 1 ] && margs+=(--formal)
      [ -n "$max_words" ] && margs+=(--max-words "$max_words")
      [ -n "$max_chars" ] && margs+=(--max-chars "$max_chars")
      mout="$("$PY" "$here/metrics.py" "${margs[@]}" 2>&1)"
      mstatus=$?
      printf '%s\n' "$mout" | grep -v '^METRICS '
      mline="$(printf '%s\n' "$mout" | grep '^METRICS ' | tail -n 1)"
      if [ "$mstatus" -ne 0 ] || [ -z "$mline" ]; then
        echo "verify.sh: metrics.py failed" >&2
        exit 2
      fi
      ma="$(printf '%s' "$mline" | sed -E 's/.*A=([0-9]+).*/\1/')"
      mb="$(printf '%s' "$mline" | sed -E 's/.*B=([0-9]+).*/\1/')"
      mfail="$(printf '%s' "$mline" | sed -E 's/.*FAIL=([0-9]+).*/\1/')"
    fi
  fi

  echo "-- summary: dash=$dash_hits tierA=$a_hits tierB=$b_hits jargon=$j_hits reader=$r_hits metricsA=$ma metricsB=$mb fail=$mfail invisible=$inv_hits"
  echo ""

  tot_dash=$((tot_dash + dash_hits)); tot_inv=$((tot_inv + inv_hits)); tot_a=$((tot_a + a_hits)); tot_b=$((tot_b + b_hits))
  tot_j=$((tot_j + j_hits)); tot_r=$((tot_r + r_hits)); tot_ma=$((tot_ma + ma)); tot_mb=$((tot_mb + mb))
  tot_fail=$((tot_fail + mfail))
done

reasons=""
add_reason() { if [ -z "$reasons" ]; then reasons="$1"; else reasons="$reasons, $1"; fi; }
[ "$tot_dash" -ne 0 ] && { status=1; add_reason "dashes"; }
[ "$tot_inv" -ne 0 ] && { status=1; add_reason "invisible characters"; }
[ "$tot_fail" -ne 0 ] && { status=1; add_reason "length limits"; }
if [ "$strict" = "1" ]; then
  [ "$tot_a" -ne 0 ] && { status=1; add_reason "Tier A patterns"; }
  [ "$tot_r" -ne 0 ] && { status=1; add_reason "reader words"; }
  [ "$tot_ma" -ne 0 ] && { status=1; add_reason "metric checks"; }
fi

if [ "$status" -ne 0 ]; then
  echo "FAIL: $reasons. Fix before delivery."
elif [ "$self_sweep" -eq 1 ] && [ "$run_structural" -eq 0 ]; then
  echo "PASS: no dash defects in the skill's own docs."
else
  warnings=$((tot_b + tot_j + tot_mb))
  [ "$strict" = "1" ] || warnings=$((warnings + tot_a + tot_r + tot_ma))
  note=""
  [ "$metrics_skipped" -eq 1 ] && note=" Metrics were not run (no python3)."
  if [ "$warnings" -eq 0 ]; then
    echo "PASS: pattern scan clean. It finds known patterns only; it can't judge tone or fit, so read it once as the reader would.$note"
  else
    echo "PASS: no blocking defects. $warnings warning(s) above; review each (a needed term or a real contrast can stay).$note"
  fi
fi

exit "$status"
