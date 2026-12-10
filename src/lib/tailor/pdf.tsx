import "server-only";
import { Document, Link, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ResumeDoc } from "./prompt";

// Built-in PDF fonts (Times for headings, Helvetica for text): no font files, and text stays selectable for ATS parsers.
const s = StyleSheet.create({
  page: { paddingTop: 44, paddingBottom: 44, paddingHorizontal: 50, fontFamily: "Helvetica", fontSize: 10, lineHeight: 1.4, color: "#111" },
  name: { fontFamily: "Times-Roman", fontSize: 26, lineHeight: 1.1 },
  meta: { marginTop: 4, color: "#555", fontSize: 9.5 },
  h2: { fontFamily: "Times-Roman", fontSize: 13, marginTop: 16, marginBottom: 6, paddingBottom: 3, borderBottomWidth: 0.6, borderBottomColor: "#bbb" },
  role: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  roleTitle: { fontFamily: "Helvetica-Bold", fontSize: 10.5 },
  dates: { color: "#555", fontSize: 9.5 },
  blurb: { color: "#555", fontSize: 9.5, marginBottom: 2 },
  bullet: { flexDirection: "row", marginTop: 2 },
  dot: { width: 10 },
  bulletText: { flex: 1 },
  link: { color: "#111", textDecoration: "none" },
  letter: { fontSize: 11, lineHeight: 1.55 },
});

function Header({ d }: { d: ResumeDoc }) {
  const links = Object.values(d.links);
  return (
    <View>
      <Text style={s.name}>{d.name}</Text>
      <Text style={s.meta}>
        {[d.headline, d.location].filter(Boolean).join(" · ")}
        {links.map((l) => (
          <Text key={l}>
            {"  ·  "}
            <Link src={l} style={s.link}>{l.replace(/^https?:\/\/(www\.)?/, "")}</Link>
          </Text>
        ))}
      </Text>
    </View>
  );
}

export function resumePdf(d: ResumeDoc) {
  return renderToBuffer(
    <Document title={`${d.name} – Resume`} author={d.name}>
      <Page size="A4" style={s.page}>
        <Header d={d} />
        <Text style={s.h2}>Summary</Text>
        <Text>{d.summary}</Text>
        <Text style={s.h2}>Experience</Text>
        {d.experience.map((e, i) => (
          <View key={i} wrap={false}>
            <View style={s.role}>
              <Text style={s.roleTitle}>{e.title}, {e.company}</Text>
              <Text style={s.dates}>{e.dates}</Text>
            </View>
            {e.blurb && <Text style={s.blurb}>{e.blurb}</Text>}
            {e.bullets.map((b, j) => (
              <View key={j} style={s.bullet}>
                <Text style={s.dot}>•</Text>
                <Text style={s.bulletText}>{b}</Text>
              </View>
            ))}
          </View>
        ))}
        {d.education.length > 0 && (
          <>
            <Text style={s.h2}>Education</Text>
            {d.education.map((e) => <Text key={e}>{e}</Text>)}
          </>
        )}
        {d.skills.length > 0 && (
          <>
            <Text style={s.h2}>Skills</Text>
            <Text>{d.skills.join(" · ")}</Text>
          </>
        )}
      </Page>
    </Document>,
  );
}

export function coverPdf(d: ResumeDoc, note: string, to: { company: string; role: string }) {
  return renderToBuffer(
    <Document title={`${d.name} – Cover note – ${to.company}`} author={d.name}>
      <Page size="A4" style={s.page}>
        <Header d={d} />
        <Text style={[s.meta, { marginTop: 24, marginBottom: 16 }]}>{to.role}, {to.company}</Text>
        {note.split(/\n{2,}/).map((para, i) => (
          <Text key={i} style={[s.letter, { marginBottom: 10 }]}>{para.trim()}</Text>
        ))}
      </Page>
    </Document>,
  );
}
