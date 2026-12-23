/** Abbreviation, name, and the genitive used in star names ("Alpha Centauri"). */
const TABLE = `
And|Andromeda|Andromedae
Ant|Antlia|Antliae
Aps|Apus|Apodis
Aqr|Aquarius|Aquarii
Aql|Aquila|Aquilae
Ara|Ara|Arae
Ari|Aries|Arietis
Aur|Auriga|Aurigae
Boo|Boötes|Boötis
Cae|Caelum|Caeli
Cam|Camelopardalis|Camelopardalis
Cnc|Cancer|Cancri
CVn|Canes Venatici|Canum Venaticorum
CMa|Canis Major|Canis Majoris
CMi|Canis Minor|Canis Minoris
Cap|Capricornus|Capricorni
Car|Carina|Carinae
Cas|Cassiopeia|Cassiopeiae
Cen|Centaurus|Centauri
Cep|Cepheus|Cephei
Cet|Cetus|Ceti
Cha|Chamaeleon|Chamaeleontis
Cir|Circinus|Circini
Col|Columba|Columbae
Com|Coma Berenices|Comae Berenices
CrA|Corona Australis|Coronae Australis
CrB|Corona Borealis|Coronae Borealis
Crv|Corvus|Corvi
Crt|Crater|Crateris
Cru|Crux|Crucis
Cyg|Cygnus|Cygni
Del|Delphinus|Delphini
Dor|Dorado|Doradus
Dra|Draco|Draconis
Equ|Equuleus|Equulei
Eri|Eridanus|Eridani
For|Fornax|Fornacis
Gem|Gemini|Geminorum
Gru|Grus|Gruis
Her|Hercules|Herculis
Hor|Horologium|Horologii
Hya|Hydra|Hydrae
Hyi|Hydrus|Hydri
Ind|Indus|Indi
Lac|Lacerta|Lacertae
Leo|Leo|Leonis
LMi|Leo Minor|Leonis Minoris
Lep|Lepus|Leporis
Lib|Libra|Librae
Lup|Lupus|Lupi
Lyn|Lynx|Lyncis
Lyr|Lyra|Lyrae
Men|Mensa|Mensae
Mic|Microscopium|Microscopii
Mon|Monoceros|Monocerotis
Mus|Musca|Muscae
Nor|Norma|Normae
Oct|Octans|Octantis
Oph|Ophiuchus|Ophiuchi
Ori|Orion|Orionis
Pav|Pavo|Pavonis
Peg|Pegasus|Pegasi
Per|Perseus|Persei
Phe|Phoenix|Phoenicis
Pic|Pictor|Pictoris
Psc|Pisces|Piscium
PsA|Piscis Austrinus|Piscis Austrini
Pup|Puppis|Puppis
Pyx|Pyxis|Pyxidis
Ret|Reticulum|Reticuli
Sge|Sagitta|Sagittae
Sgr|Sagittarius|Sagittarii
Sco|Scorpius|Scorpii
Scl|Sculptor|Sculptoris
Sct|Scutum|Scuti
Ser|Serpens|Serpentis
Sex|Sextans|Sextantis
Tau|Taurus|Tauri
Tel|Telescopium|Telescopii
Tri|Triangulum|Trianguli
TrA|Triangulum Australe|Trianguli Australis
Tuc|Tucana|Tucanae
UMa|Ursa Major|Ursae Majoris
UMi|Ursa Minor|Ursae Minoris
Vel|Vela|Velorum
Vir|Virgo|Virginis
Vol|Volans|Volantis
Vul|Vulpecula|Vulpeculae`;

const names = new Map(
  TABLE.trim().split("\n").map((line) => {
    const [abbreviation, name, genitive] = line.split("|") as [string, string, string];
    return [abbreviation, { name, genitive }];
  }),
);
if (names.size !== 88) throw new Error(`Expected 88 constellations, have ${names.size}`);

export function constellation(abbreviation: string): { name: string; genitive: string } {
  const found = names.get(abbreviation);
  if (!found) throw new Error(`Unknown constellation "${abbreviation}"`);
  return found;
}

const RAD = Math.PI / 180;

/** Precesses J2000 degrees to B1875, the epoch the constellation borders were drawn for. */
function toB1875(ra: number, dec: number): { hours: number; dec: number } {
  const T = (2405889.25855 - 2451545) / 36525;
  const arcsec = RAD / 3600;
  const zeta = (2306.2181 * T + 0.30188 * T ** 2 + 0.017998 * T ** 3) * arcsec;
  const z = (2306.2181 * T + 1.09468 * T ** 2 + 0.018203 * T ** 3) * arcsec;
  const theta = (2004.3109 * T - 0.42665 * T ** 2 - 0.041833 * T ** 3) * arcsec;
  const a = Math.cos(dec * RAD) * Math.sin(ra * RAD + zeta);
  const b = Math.cos(theta) * Math.cos(dec * RAD) * Math.cos(ra * RAD + zeta) - Math.sin(theta) * Math.sin(dec * RAD);
  const c = Math.sin(theta) * Math.cos(dec * RAD) * Math.cos(ra * RAD + zeta) + Math.cos(theta) * Math.sin(dec * RAD);
  const hours = ((((Math.atan2(a, b) + z) / RAD) % 360) + 360) % 360 / 15;
  return { hours, dec: Math.asin(c) / RAD };
}

/** Reads the border table of Roman (1987): the first row that fits is the constellation. */
export function borders(table: string): (ra: number, dec: number) => string {
  const rows = table.split("\n").filter((line) => line.trim() && !line.startsWith("#")).map((line) => {
    const [from, to, low, name] = line.trim().split(/\s+/) as [string, string, string, string];
    return { from: Number(from), to: Number(to), low: Number(low), name };
  });
  return (ra, dec) => {
    const at = toB1875(ra, dec);
    const row = rows.find((r) => at.dec >= r.low && at.hours >= r.from && at.hours < r.to);
    if (!row) throw new Error(`No constellation at ${ra}, ${dec}`);
    return row.name;
  };
}
