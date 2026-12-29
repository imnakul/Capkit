# Third-party notices

Code and data adapted into CapKit's own source. Packages installed by pnpm and Cargo are listed separately by `pnpm.cmd notices`, which also copies this file into its output.

## openbezels

- Source: https://github.com/AryanPatil5/openbezels at `5e3aa50f0cb1958316b79eed60b7c356f4045575`
- Used for: the smooth corner curve, the device drawing rules and the measurements of real devices in Studio.
- Files: `apps/desktop/src/domain/squircle.ts`, `apps/desktop/src/domain/devices.ts`, `apps/desktop/src/domain/deviceData.ts`
- Changes: rewritten in TypeScript for CapKit, with a smaller set of devices and unbranded devices added.

```text
MIT License

Copyright (c) 2026 Aryan Patil

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## apple-device-screen-specs

- Source: https://github.com/aryansbtloe/apple-device-screen-specs by aryansbtloe
- Licence: [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)
- Used for: some screen measurements, through openbezels. The values were converted to CapKit's own format.

## Other sources of measurements

openbezels also credits [screens.guide](https://screens.guide/), [ScreenCorners](https://github.com/kylebshr/ScreenCorners) and [device_geometry](https://pub.dev/packages/device_geometry).

## Trademarks

Device names belong to their owners and only say which device a drawing resembles. The drawings carry no logos. Apple, Google and Samsung did not make or approve them.
