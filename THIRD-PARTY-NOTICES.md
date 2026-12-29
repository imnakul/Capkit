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

## Mockup photos

Not part of the installer. Studio downloads each photo from Burst by Shopify when the user chooses it; small previews of them ship with CapKit.

- Licence: [Burst "Some Rights Reserved"](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved). The photos may be used, changed and shared, also commercially. They may not be sold as they are or collected into a competing photo service.
- Changes: cropped around the device and made smaller. The user's own picture is placed on the screen.

| In CapKit | Photo by | Source |
| --- | --- | --- |
| Pink studio | Avelino Calvar Martinez | [Burst](https://www.shopify.com/stock-photos/photos/floating-mobile-phone-on-pink-surface) |
| Yellow studio | Avelino Calvar Martinez | [Burst](https://www.shopify.com/stock-photos/photos/yellow-background-with-a-mobile-floating) |
| Marble desk | Avelino Calvar Martinez | [Burst](https://www.shopify.com/stock-photos/photos/flatlay-of-a-cell-phone-floating-with-laptop-and-tablet) |
| Walnut table | Tyler Lastovich | [Burst](https://www.shopify.com/stock-photos/photos/black-smartphone-displays-the-word-hello) |
| Coffee break | Sarah Pflug | [Burst](https://www.shopify.com/stock-photos/photos/black-coffee-and-phone-flatlay) |
| Café laptop | Patchanu Noree | [Burst](https://www.shopify.com/stock-photos/photos/laptop-computer-on-wooden-table) |
| Minimal desk | Matthew Henry | [Burst](https://www.shopify.com/stock-photos/photos/front-facing-view-of-minimal-desk-setup) |

## Trademarks

Device names belong to their owners and only say which device a drawing resembles. The drawings carry no logos. Apple, Google and Samsung did not make or approve them.
