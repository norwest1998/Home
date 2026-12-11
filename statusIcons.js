/* Committee election status icons, shared by nominations.html and committeeFormation.js.
   The sheets keep the full text (the backend matches on it); pages show the icon with the text as a tooltip.
   Order = lifecycle order (used for sorting); more specific patterns come first. */
const ELECTION_STATUSES = [
  { re: /^Incomplete/i,     icon: "✅",   label: "Valid – awaiting nominee acceptance and/or seconder" },
  { re: /VALID & LOCKED/i,  icon: "🔒✅", label: "Valid & locked – accepted and seconded" },
  { re: /DECLINED/i,        icon: "🚫",   label: "Declined by the nominee" },
  { re: /INVALID/i,         icon: "❌",   label: "Invalid – nominee is not an active member" },
  { re: /LAPSED/i,          icon: "⌛",   label: "Lapsed – not accepted and seconded before nominations closed" },
  { re: /TIE/i,             icon: "⚖️",   label: "Tie – awaiting the committee's decision" },
  { re: /APPOINTED/i,       icon: "🎖️",   label: "Appointed unopposed" },
  { re: /NOT ELECTED/i,     icon: "✖️",   label: "Not elected" },
  { re: /ELECTED/i,         icon: "🏆",   label: "Elected" },
  { re: /HIGHER ROLE/i,     icon: "➖",   label: "Holds a higher role – not counted for this position" }
];
function statusInfo(s) {
  const t = String(s || ""), i = ELECTION_STATUSES.findIndex(x => x.re.test(t));
  return i < 0 ? { icon: t, label: t, rank: 99 } : { ...ELECTION_STATUSES[i], rank: i };
}
const ynIcon = v => /yes|✅/i.test(String(v)) ? "✅" : /no|❌/i.test(String(v)) ? "❌" : String(v || "");
const statusLegendHtml = () => ELECTION_STATUSES.map(x => `<span style="margin-right:14px;white-space:nowrap">${x.icon} ${x.label.split(" – ")[0]}</span>`).join("");
