# sharp / libvips notices

MengBot bundles the prebuilt sharp native binding for image processing:

- `sharp@0.35.5` — Apache-2.0
- `@img/sharp-win32-x64@0.35.5` — Apache-2.0 AND LGPL-3.0-or-later

The native binary contains libvips, which is licensed under the GNU Lesser
General Public License, version 3 or later. The corresponding LGPL text is in
`third_party/sharp/LGPL-3.0.txt` and is shipped as
`licenses/sharp-LGPL-3.0-or-later.txt` in desktop builds.

Upstream sources:

- sharp: https://github.com/lovell/sharp
- libvips: https://github.com/libvips/libvips

For a written offer of the corresponding source for the bundled libvips
build, contact the MengBot maintainers at the address published on
https://www.mengbot.com.cn/contact.html.

The Apache-2.0 text for sharp itself is the same Apache License 2.0 shipped as
`licenses/MengBot-LICENSE.txt`.
