# Club locations

`iso3166.json` contains all 249 country and territory entries from the Debian [iso-codes project](https://salsa.debian.org/iso-codes-team/iso-codes), plus 3,590 ISO 3166-2 entries without a parent subdivision (first-level entries). Territories with no first-level entries allow a country-wide selection. The UI also offers an unassigned Global option. The country and subdivision codes are internal to the picker; submitted Club data remains the existing human-readable location string.

Dataset source: Debian iso-codes `iso_3166-1.json` and `iso_3166-2.json`, described in the [Debian package documentation](https://packages.debian.org/en/trixie/iso-codes). This compact, editable table is an adaptation: it keeps the alpha-2 code, display name, and direct subdivision codes and names and removes other metadata and nested subdivisions. To update it, run `python generate.py /path/to/iso-codes/data` against the project's JSON directory.

Copyright © 2001–2008 Alastair McKinstry, © 2004–2016 Christian Perrier, © 2005–2025 Dr. Tobias Quathamer. The data table is distributed under LGPL-2.1-or-later. See [COPYING.LESSER](COPYING.LESSER). The location chooser fetches only this local JSON asset on the Create view; it does not use an external location service or ask for device location.
