import { z } from "zod";

/*
 * The saved choice of a device. Kept apart from the drawings in `devices.ts`,
 * because the capture window loads the design settings but never draws a device.
 */

const share = z.number().min(0).max(100);

export const deviceSettingsSchema = z.object({
  /** Kept as text so a design made with a newer device still opens. */
  id: z.string().min(1),
  finish: z.string(),
  turn: z.enum(["auto", "portrait", "landscape"]),
  /** Fill the screen and cut the rest, or show everything with bars. */
  fit: z.enum(["fill", "fit"]),
  /** Which part stays visible when the picture is cut. */
  focusX: share,
  focusY: share,
  glare: share,
  /** Text in the address field of the browser window. */
  address: z.string().max(200),
});

export type DeviceSettings = z.infer<typeof deviceSettingsSchema>;
export type DeviceTurn = DeviceSettings["turn"];

export const defaultDeviceSettings: DeviceSettings = {
  id: "phone",
  finish: "",
  turn: "auto",
  fit: "fill",
  focusX: 50,
  // The top of a page says what it is; the middle rarely does.
  focusY: 0,
  glare: 0,
  address: "",
};
