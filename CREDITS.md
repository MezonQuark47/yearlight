# Credits

The code is under the [MIT licence](LICENSE). The data and pictures below are other people's work
and keep their own licences. Files in `web/public/sky` are made partly from the HYG database, so
they are shared under CC BY-SA 4.0.

| What | Where from | Licence | Used for |
| --- | --- | --- | --- |
| Fifth Catalogue of Nearby Stars (CNS5) | A. Golovin, S. Reffert, A. Just, S. Jordan, A. Vani and H. Jahreiß, *Astronomy & Astrophysics* 670, A19 (2023), [doi:10.1051/0004-6361/202244250](https://doi.org/10.1051/0004-6361/202244250), from the [GAVO Data Center](https://dc.g-vo.org/tableinfo/cns5.main) | CC BY 4.0 | numbers, positions, distances and their errors in `neighbours.json` |
| HYG star database 4.4 | [David Nash, astronexus](https://codeberg.org/astronexus/hyg) | CC BY-SA 4.0 | star names, brightness and colour, and all of `background.bin` |
| The Milky Way panorama | [ESO/S. Brunier](https://www.eso.org/public/images/eso0932a/) | CC BY 4.0 | `milkyway.jpg`; the stars were taken out and drawn from the catalogues instead |
| Towns with more than 500 people | [GeoNames](https://www.geonames.org/) | CC BY 4.0 | `towns.bin`, the lights on the night side |
| Land, 1:50m | [Natural Earth](https://www.naturalearthdata.com/) | public domain | `land.png` |
| Constellation borders | N. G. Roman, *PASP* 99, 695 (1987), as distributed with [Astropy](https://www.astropy.org/) | | which constellation a star is in |
| Noto Serif Display, Licorice | by way of [Fontsource](https://fontsource.org/) | SIL Open Font License 1.1 | type and handwriting |

Distances were turned into days of light travel, moved to the start of 2027 with each star's own
motion, and stars whose distance is not known well enough were left out. `catalogue/build.ts` is
the whole of it.

The idea of drawing the light as a shell that shows where it cuts through dust comes from Hubble's
pictures of the light echo around V838 Monocerotis. No NASA material is used.
