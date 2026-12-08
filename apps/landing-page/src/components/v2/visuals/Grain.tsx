"use client";

import * as React from "react"

interface Props {
    opacity: number
    size: number
    style?: React.CSSProperties
}

// Static SVG turbulence tile: white specks whose alpha follows the noise.
const SVG = "<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 2.2 -1.1'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>"
const NOISE = 'url("data:image/svg+xml;utf8,' + SVG + '")'

export function Grain(props: Props): React.ReactElement {
    const { opacity = 0.09, size = 180, style } = props
    return (
        <div
            aria-hidden="true"
            style={{ width: "100%", height: "100%", pointerEvents: "none", backgroundImage: NOISE, backgroundSize: size + "px " + size + "px", opacity, ...style }}
        />
    )
}
