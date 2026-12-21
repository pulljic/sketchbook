"use client"

/**
 * Sketchbook: a hardcover, pebbled-leather sketchbook for React.
 *
 * In place it shows a closed book; on hover the front cover lifts. Click (or
 * Enter / Space) opens it over a blurred backdrop, where the pages turn like
 * soft paper and the covers like stiff boards. Arrow keys, the scroll wheel
 * and dragging a page corner all turn pages; Escape or clicking outside closes.
 *
 * The book fills its parent, so give the parent a width and height.
 * Needs react, react-dom and framer-motion.
 *
 * Designed and built by Mia Puljic: https://miapuljic.framer.website
 * Source: https://github.com/pulljic/sketchbook
 * Copyright (c) 2026 Mia Puljic. MIT License: keep this notice in copies.
 */

import * as React from "react"
import {
    forwardRef,
    useCallback,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react"
import { createPortal } from "react-dom"
import {
    animate,
    motion,
    motionValue,
    useReducedMotion,
    useTransform,
    MotionValue,
} from "framer-motion"
import leatherImage from "./leather.jpg"

// Types

export type SketchbookImage = { src?: string; srcSet?: string; alt?: string }
export type SketchbookPage = {
    /** The artwork. Transparent PNGs look best: they sit on the paper. */
    image?: SketchbookImage
    alt?: string
    /** Size on the page, 10 to 100 (percent). Default 80. */
    size?: number
    /** Nudge, -40 to 40 (percent of the page). */
    x?: number
    y?: number
    /** Rotation in degrees, -15 to 15. */
    tilt?: number
}
type Img = SketchbookImage
type Art = SketchbookPage
type Pt = { x: number; y: number }
type Poly = number[][]
type Corner = "top" | "bottom"

type FaceSpec =
    | { kind: "coverOut"; title: boolean }
    | { kind: "coverIn"; side: "front" | "back" }
    | { kind: "note" }
    | { kind: "blank" }
    | { kind: "art"; art: Art }

type LeafSpec = { front: FaceSpec; back: FaceSpec; paper: boolean }

type Look = {
    coverColor: string
    grain: number
    texture: string | null
    paperColor: string
    endpaperColor: string
    dotColor: string
    dotSpacing: number
    ribbonColor: string
    coverText: string
    coverFont: any
    debossColor: string
    debossDepth: number
    noteText: string
    noteFont: any
    noteColor: string
}

type BookHandle = {
    goTo: (s: number, fast?: boolean) => Promise<void>
    step: (dir: 1 | -1) => void
    lift: (deg: number) => void
    coverRect: () => DOMRect | null
}

type Fold = {
    leaf: number
    side: 1 | -1
    corner: Corner
    px: MotionValue<number>
    py: MotionValue<number>
    mode: "peek" | "press" | "anim"
}

export interface SketchbookProps {
    /** Artwork, one entry per page, in order. The first page is always the "In case of loss" note. */
    pages?: SketchbookPage[]
    /** Cover leather colour. */
    coverColor?: string
    /** Text debossed on the front cover. Empty for none. */
    coverText?: string
    /** CSS font styles for the debossed title, e.g. { fontFamily: "Georgia", fontWeight: 700 }. */
    coverFont?: React.CSSProperties
    debossColor?: string
    /** 0 to 2. */
    debossDepth?: number
    /** Pebble size, 10 to 60 (percent). */
    grain?: number
    ribbonColor?: string
    paperColor?: string
    endpaperColor?: string
    dotColor?: string
    /** Dot grid spacing, 2 to 8 (percent of the page width). */
    dotSpacing?: number
    /** Text on the first page. */
    noteText?: string
    noteFont?: React.CSSProperties
    noteColor?: string
    /** Book height as a percentage of the container, 40 to 86. */
    bookSize?: number
    /** How far the cover lifts on hover, in degrees (0 to 60). */
    hoverAngle?: number
    /** Backdrop blur in px when open. */
    backdropBlur?: number
    /** Backdrop darkness when open, 0 to 0.9. */
    backdropShade?: number
    /** Leather texture image URL. Defaults to the bundled leather.jpg; null for plain leather. */
    texture?: string | null
    className?: string
    style?: React.CSSProperties
}

const PAGE_RATIO = 0.7
const EASE: [number, number, number, number] = [0.32, 0.08, 0.24, 1]
const FLIP_TIME = 0.8
const SERIF = '"Redaction", "Redaction 50", Georgia, "Times New Roman", serif'

// One viewpoint for everything. view 0 = the closed book in place, seen from
// a little to the right; view 1 = flat, seen straight on (the opened book).
// Distances are in page widths. The closed book's thickness is real 3D depth
// (boards and page block sit at their own depth), so the edges you see at rest
// and the swinging cover come from the same projection.
const TILE_P = 4.5
const TILE_OX = 3.5
const TILE_OY = 0.4
const OPEN_P = 5
const OPEN_OX = 1
const OPEN_OY = 0.5
const BOARD = 0.014
const BLOCK = 0.09
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const TABLE_SHADOW =
    "0 1px 2px rgba(20,25,20,0.20), 0 6px 14px -4px rgba(20,25,20,0.24), 0 22px 36px -16px rgba(20,25,20,0.34)"
const CONTACT_SHADOW = "0 1px 2px rgba(20,25,20,0.16)"
const ZERO = motionValue(0)

// Pebbled leather texture: a seamless 256px tile, precomputed once (a lit
// Voronoi bump map) and shipped as leather.jpg. Some bundlers import images
// as a URL string, others (Next.js) as an object with a src.
const LEATHER_URL: string =
    typeof (leatherImage as any) === "string"
        ? (leatherImage as any)
        : (leatherImage as any)?.src ?? ""

// Page fold geometry. Coordinates are relative to the top of the spine,
// x grows to the right, y grows down. A page is W wide and H tall.

function clipPoly(poly: Poly, f: (p: number[]) => number): Poly {
    const out: Poly = []
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i]
        const b = poly[(i + 1) % poly.length]
        const fa = f(a)
        const fb = f(b)
        if (fa >= 0) out.push(a)
        if (fa >= 0 !== fb >= 0) {
            const t = fa / (fa - fb)
            out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
        }
    }
    return out
}

const EMPTY = "polygon(0px 0px, 0px 0px, 0px 0px)"

function polyCss(poly: Poly, ox: number, oy: number): string {
    if (poly.length < 3) return EMPTY
    return (
        "polygon(" +
        poly
            .map(
                (p) =>
                    (p[0] - ox).toFixed(2) +
                    "px " +
                    (p[1] - oy).toFixed(2) +
                    "px"
            )
            .join(", ") +
        ")"
    )
}

type FoldGeo = {
    keep: string
    flap: string
    fx: number
    fy: number
    frot: number
    flapShade: string
    fsx: number
    fsy: number
    fsrot: number
    fsw: number
    under: string
    usx: number
    usy: number
    usrot: number
    s: number
}

function foldGeo(
    P: Pt,
    side: number,
    corner: Corner,
    W: number,
    H: number
): FoldGeo {
    const C = { x: side * W, y: corner === "bottom" ? H : 0 }
    const x0 = side > 0 ? 0 : -W
    const x1 = side > 0 ? W : 0
    const rect: Poly = [
        [x0, 0],
        [x1, 0],
        [x1, H],
        [x0, H],
    ]
    const flapLeft = -x1
    const dx = C.x - P.x
    const dy = C.y - P.y
    const len = Math.hypot(dx, dy)
    const B = 2 * W
    const BH = H
    const HH = 3 * H
    if (len < 0.5)
        return {
            keep: polyCss(rect, x0, 0),
            flap: EMPTY,
            fx: 0,
            fy: 0,
            frot: 0,
            flapShade: EMPTY,
            fsx: 0,
            fsy: 0,
            fsrot: 0,
            fsw: 0,
            under: EMPTY,
            usx: 0,
            usy: 0,
            usrot: 0,
            s: 0,
        }
    const n0 = dx / len
    const n1 = dy / len
    const mx = (C.x + P.x) / 2
    const my = (C.y + P.y) / 2
    const sideOf = (p: number[]) => (p[0] - mx) * n0 + (p[1] - my) * n1
    const keep = clipPoly(rect, (p) => -sideOf(p))
    const fold = clipPoly(rect, sideOf)
    const reflect = (p: number[]) => {
        const d = 2 * sideOf(p)
        return [p[0] - d * n0, p[1] - d * n1]
    }
    const flapScreen = fold.map(reflect)
    const flapNat = fold.map((p) => [-p[0], p[1]])
    // Turning the sheet over and folding it is a rotation plus a move
    const a = -(1 - 2 * n0 * n0)
    const b = 2 * n0 * n1
    const md = 2 * (mx * n0 + my * n1)
    const k = Math.min(1, len / (2 * W))
    const s = Math.min(1, Math.sin(Math.PI * k) * 2.2)
    const toDeg = 180 / Math.PI
    return {
        keep: polyCss(keep, x0, 0),
        flap: polyCss(flapNat, flapLeft, 0),
        fx: md * n0,
        fy: md * n1,
        frot: Math.atan2(b, a) * toDeg,
        flapShade: polyCss(flapScreen, -B, -BH),
        fsx: mx + B,
        fsy: my + BH - HH,
        fsrot: Math.atan2(-n1, -n0) * toDeg,
        fsw: len / 2,
        under: polyCss(fold, -B, -BH),
        usx: mx + B,
        usy: my + BH - HH,
        usrot: Math.atan2(n1, n0) * toDeg,
        s,
    }
}

function FoldLayer({
    fold,
    W,
    H,
    left,
    top,
    z,
    staticFace,
    flapFace,
}: {
    fold: Fold
    W: number
    H: number
    left: number
    top: number
    z: number
    staticFace: React.ReactNode
    flapFace: React.ReactNode
}) {
    const { side, corner } = fold
    const g = useTransform([fold.px, fold.py], ([x, y]: number[]) =>
        foldGeo({ x, y }, side, corner, W, H)
    )
    const keep = useTransform(g, (v: FoldGeo) => v.keep)
    const flap = useTransform(g, (v: FoldGeo) => v.flap)
    const fx = useTransform(g, (v: FoldGeo) => v.fx)
    const fy = useTransform(g, (v: FoldGeo) => v.fy)
    const frot = useTransform(g, (v: FoldGeo) => v.frot)
    const flapShade = useTransform(g, (v: FoldGeo) => v.flapShade)
    const fsx = useTransform(g, (v: FoldGeo) => v.fsx)
    const fsy = useTransform(g, (v: FoldGeo) => v.fsy)
    const fsrot = useTransform(g, (v: FoldGeo) => v.fsrot)
    const fsw = useTransform(g, (v: FoldGeo) => v.fsw)
    const under = useTransform(g, (v: FoldGeo) => v.under)
    const usx = useTransform(g, (v: FoldGeo) => v.usx)
    const usy = useTransform(g, (v: FoldGeo) => v.usy)
    const usrot = useTransform(g, (v: FoldGeo) => v.usrot)
    const s = useTransform(g, (v: FoldGeo) => v.s)
    const drop = useTransform(
        g,
        (v: FoldGeo) =>
            "drop-shadow(0px " +
            (W * 0.004).toFixed(2) +
            "px " +
            (W * 0.018).toFixed(2) +
            "px rgba(25, 20, 10, " +
            (0.28 * v.s).toFixed(3) +
            "))"
    )
    const HH = 3 * H
    // Plain object (not CSSProperties) so it fits both div and motion.div styles
    const box = {
        position: "absolute" as const,
        left: -2 * W,
        top: -H,
        width: 4 * W,
        height: 3 * H,
        overflow: "hidden" as const,
    }
    return (
        <div
            style={{
                position: "absolute",
                left,
                top,
                width: 0,
                height: 0,
                zIndex: z,
                pointerEvents: "none",
            }}
        >
            <motion.div
                style={{
                    position: "absolute",
                    left: side > 0 ? 0 : -W,
                    top: 0,
                    width: W,
                    height: H,
                    clipPath: keep,
                }}
            >
                {staticFace}
            </motion.div>
            <motion.div style={{ ...box, clipPath: under, opacity: s }}>
                <motion.div
                    style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        width: W * 0.24,
                        height: 2 * HH,
                        originX: 0,
                        originY: 0.5,
                        x: usx,
                        y: usy,
                        rotate: usrot,
                        background:
                            "linear-gradient(to right, rgba(35, 28, 15, 0.30), rgba(35, 28, 15, 0.09) 38%, rgba(35, 28, 15, 0))",
                    }}
                />
            </motion.div>
            <motion.div
                style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    width: 0,
                    height: 0,
                    filter: drop,
                }}
            >
                <motion.div
                    style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        width: 0,
                        height: 0,
                        originX: 0,
                        originY: 0,
                        x: fx,
                        y: fy,
                        rotate: frot,
                    }}
                >
                    <motion.div
                        style={{
                            position: "absolute",
                            left: side > 0 ? -W : 0,
                            top: 0,
                            width: W,
                            height: H,
                            clipPath: flap,
                        }}
                    >
                        {flapFace}
                    </motion.div>
                </motion.div>
            </motion.div>
            <motion.div style={{ ...box, clipPath: flapShade, opacity: s }}>
                <motion.div
                    style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        width: fsw,
                        height: 2 * HH,
                        originX: 0,
                        originY: 0.5,
                        x: fsx,
                        y: fsy,
                        rotate: fsrot,
                        background:
                            "linear-gradient(to right, rgba(40, 32, 18, 0.16), rgba(255, 253, 247, 0.55) 13%, rgba(255, 253, 247, 0.14) 42%, rgba(40, 32, 18, 0.05) 72%, rgba(40, 32, 18, 0.16))",
                    }}
                />
            </motion.div>
        </div>
    )
}

// Surfaces

function Leather({
    look,
    pageW,
    radius,
    shadow,
    children,
}: {
    look: Look
    pageW: number
    radius: string
    shadow?: string
    children?: React.ReactNode
}) {
    const tile = Math.max(24, (pageW * look.grain) / 100)
    return (
        <div
            style={{
                position: "absolute",
                inset: 0,
                background: look.coverColor,
                borderRadius: radius,
                overflow: "hidden",
                boxShadow: shadow,
            }}
        >
            {look.texture && (
                <div
                    style={{
                        position: "absolute",
                        inset: 0,
                        backgroundImage: "url(" + look.texture + ")",
                        backgroundSize: tile + "px " + tile + "px",
                        mixBlendMode: "soft-light",
                        opacity: 0.9,
                    }}
                />
            )}
            {children}
        </div>
    )
}

function Deboss({ look, size }: { look: Look; size: number }) {
    const depth = Math.max(0, look.debossDepth)
    const e = Math.max(0.5, size * 0.045) * Math.max(0.4, depth)
    const base: React.CSSProperties = {
        position: "absolute",
        left: 0,
        top: 0,
        fontFamily: SERIF,
        ...(look.coverFont || {}),
        fontSize: size,
        letterSpacing: "0.12em",
        lineHeight: 1,
        whiteSpace: "nowrap",
        userSelect: "none",
    }
    return (
        <div style={{ position: "relative" }} aria-hidden="true">
            <span
                style={{ ...base, position: "relative", visibility: "hidden" }}
            >
                {look.coverText}
            </span>
            <span
                style={{
                    ...base,
                    color:
                        "rgba(255, 255, 255, " +
                        Math.min(0.5, 0.2 * depth) +
                        ")",
                    transform: "translateY(" + e + "px)",
                }}
            >
                {look.coverText}
            </span>
            <span
                style={{
                    ...base,
                    color: "rgba(0, 0, 0, " + Math.min(0.85, 0.5 * depth) + ")",
                    transform: "translateY(" + -e + "px)",
                }}
            >
                {look.coverText}
            </span>
            <span style={{ ...base, color: look.coverColor }}>
                {look.coverText}
            </span>
            <span style={{ ...base, color: look.debossColor }}>
                {look.coverText}
            </span>
        </div>
    )
}

function Paper({
    look,
    pageW,
    side,
    color,
    dots = true,
    children,
}: {
    look: Look
    pageW: number
    side: "front" | "back"
    color?: string
    dots?: boolean
    children?: React.ReactNode
}) {
    // front = right-hand page (spine on its left), back = left-hand page
    const gutter =
        "linear-gradient(to " +
        (side === "front" ? "right" : "left") +
        ", rgba(40,30,15,0.16), rgba(40,30,15,0.04) 7%, rgba(40,30,15,0) 16%)"
    const r = side === "front" ? "0 2px 2px 0" : "2px 0 0 2px"
    const gap = Math.max(4, (pageW * look.dotSpacing) / 100)
    const dot = Math.max(0.5, pageW * 0.0021)
    return (
        <div
            style={{
                position: "absolute",
                inset: 0,
                background: color || look.paperColor,
                borderRadius: r,
                overflow: "hidden",
            }}
        >
            {dots && (
                <div
                    style={{
                        position: "absolute",
                        inset: gap * 0.9 + "px",
                        backgroundImage:
                            "radial-gradient(circle, " +
                            look.dotColor +
                            " " +
                            dot +
                            "px, transparent " +
                            (dot + 0.6) +
                            "px)",
                        backgroundSize: gap + "px " + gap + "px",
                        backgroundPosition: "center",
                    }}
                />
            )}
            {children}
            <div
                style={{
                    position: "absolute",
                    inset: 0,
                    background: gutter,
                    pointerEvents: "none",
                }}
            />
        </div>
    )
}

// One sheet that turns around the spine (used for the stiff covers, and for pages at rest)

function Leaf({
    rot,
    index,
    count,
    box,
    hidden,
    front,
    back,
    z,
    edge,
    edgeColor,
    edgeInset = 0,
}: {
    rot: MotionValue<number>
    index: number
    count: number
    box: { left: number; top: number; width: number; height: number }
    hidden: boolean
    front: React.ReactNode
    back: React.ReactNode
    z?: MotionValue<number>
    edge?: MotionValue<number>
    edgeColor?: string
    edgeInset?: number
}) {
    const zi = useTransform(rot, (r: number) =>
        r <= -90 ? index + 1 : count - index + 1
    )
    const frontShade = useTransform(rot, [0, -90, -180], [0, 0.32, 0.32])
    const backShade = useTransform(rot, [0, -90, -180], [0.32, 0.32, 0])
    // A board has thickness: its inner face sits one board below the outer one
    const backZ = useTransform(edge || ZERO, (e: number) => -e)
    const face = {
        position: "absolute" as const,
        inset: 0,
        backfaceVisibility: "hidden" as const,
        WebkitBackfaceVisibility: "hidden" as const,
    }
    return (
        <motion.div
            style={{
                position: "absolute",
                ...box,
                transformOrigin: "0% 50%",
                transformStyle: "preserve-3d",
                z: z || 0,
                rotateY: rot,
                zIndex: zi,
                visibility: hidden ? "hidden" : "visible",
            }}
        >
            <div style={face}>
                {front}
                <motion.div
                    style={{
                        position: "absolute",
                        inset: 0,
                        opacity: frontShade,
                        background:
                            "linear-gradient(to right, rgba(20,20,15,0.55), rgba(20,20,15,0.1))",
                        pointerEvents: "none",
                    }}
                />
            </div>
            <motion.div style={{ ...face, z: backZ, rotateY: 180 }}>
                {back}
                <motion.div
                    style={{
                        position: "absolute",
                        inset: 0,
                        opacity: backShade,
                        background:
                            "linear-gradient(to left, rgba(20,20,15,0.55), rgba(20,20,15,0.1))",
                        pointerEvents: "none",
                    }}
                />
            </motion.div>
            {edge ? (
                <motion.div
                    style={{
                        position: "absolute",
                        left: "100%",
                        top: edgeInset,
                        bottom: edgeInset,
                        width: edge,
                        originX: 0,
                        originY: 0.5,
                        rotateY: 90,
                        backfaceVisibility: "hidden",
                        WebkitBackfaceVisibility: "hidden",
                        background:
                            "linear-gradient(to right, rgba(0,0,0,0.34), rgba(0,0,0,0.52)), " +
                            edgeColor,
                        pointerEvents: "none",
                    }}
                />
            ) : null}
        </motion.div>
    )
}

// The book: stiff covers, soft pages, ribbon. Used in place and in the opened view.

type BookProps = {
    pageH: number
    pages: Art[]
    look: Look
    startSpread: number
    startLift?: number
    interactive: boolean
    tile: boolean
    view?: MotionValue<number>
    onOutside?: () => void
}

const clampR = (q: Pt, c: Pt, rad: number): Pt => {
    const dx = q.x - c.x
    const dy = q.y - c.y
    const d = Math.hypot(dx, dy)
    return d <= rad ? q : { x: c.x + (dx * rad) / d, y: c.y + (dy * rad) / d }
}

const Book = forwardRef<BookHandle, BookProps>(function Book(p, ref) {
    const {
        pageH,
        pages,
        look,
        startSpread,
        startLift = 0,
        interactive,
        tile,
        onOutside,
    } = p
    const reduce = useReducedMotion()
    const pageW = pageH * PAGE_RATIO
    const inset = Math.max(2, pageH * 0.014)
    const outerR = Math.max(3, pageH * 0.016)
    const W = pageW - inset
    const H = pageH - inset * 2
    const dims = useRef({ W, H, pageW, inset })
    dims.current = { W, H, pageW, inset }

    // Viewpoint and thickness, shared by every layer of the book.
    // Kept in sync during render (not in effects), so server renders are right too.
    const ownView = useMemo(() => motionValue(tile ? 0 : 1), [])
    if (ownView.get() !== (tile ? 0 : 1)) ownView.set(tile ? 0 : 1)
    const view = p.view || ownView
    const pwMV = useMemo(() => motionValue(pageW), [])
    const phMV = useMemo(() => motionValue(pageH), [])
    if (pwMV.get() !== pageW) pwMV.set(pageW)
    if (phMV.get() !== pageH) phMV.set(pageH)
    const persp = useTransform(
        [view, pwMV],
        ([v, w]: number[]) => mix(TILE_P, OPEN_P, v) * w + "px"
    )
    const pOrigin = useTransform(
        [view, pwMV, phMV],
        ([v, w, h]: number[]) =>
            mix(TILE_OX, OPEN_OX, v) * w + "px " + mix(TILE_OY, OPEN_OY, v) * h + "px"
    )
    const boardT = useTransform(
        [view, pwMV],
        ([v, w]: number[]) => Math.max(0, 1 - v) * BOARD * w
    )
    const blockT = useTransform(
        [view, pwMV],
        ([v, w]: number[]) => Math.max(0, 1 - v) * BLOCK * w
    )
    const paperZ = useTransform(boardT, (b: number) => -b)
    const backBoardZ = useTransform(
        [boardT, blockT],
        ([b, t]: number[]) => -(b + t)
    )

    const leaves: LeafSpec[] = useMemo(() => {
        const paper: FaceSpec[] = [{ kind: "note" }]
        ;(pages || []).forEach((art) =>
            paper.push({ kind: "art", art: art || {} })
        )
        if (paper.length % 2 === 1) paper.push({ kind: "blank" })
        const out: LeafSpec[] = [
            {
                front: { kind: "coverOut", title: true },
                back: { kind: "coverIn", side: "back" },
                paper: false,
            },
        ]
        for (let i = 0; i < paper.length; i += 2)
            out.push({ front: paper[i], back: paper[i + 1], paper: true })
        out.push({
            front: { kind: "coverIn", side: "front" },
            back: { kind: "coverOut", title: false },
            paper: false,
        })
        return out
    }, [pages])
    const L = leaves.length
    const leavesRef = useRef(leaves)
    leavesRef.current = leaves
    const clampS = (s: number) => Math.max(0, Math.min(L, Math.round(s || 0)))

    // Only the front cover lifts; the pages stay lying on the back cover
    const fan = (i: number, deg: number) => (i === 0 ? deg : 0)

    const spreadRef = useRef(clampS(startSpread))
    const [spread, setSpread] = useState(spreadRef.current)
    const offsetFor = (s: number) => {
        const w = dims.current.pageW
        return s === 0 ? -w / 2 : s === L ? w / 2 : 0
    }

    const rots = useMemo(
        () =>
            leaves.map((_, i) =>
                motionValue(
                    i < spreadRef.current
                        ? -180
                        : spreadRef.current === 0
                          ? -fan(i, startLift)
                          : 0
                )
            ),
        [L]
    )
    const bookX = useMemo(() => motionValue(offsetFor(spreadRef.current)), [])
    const busy = useRef(0)
    const pending = useRef<Record<number, () => void>>({})
    const ribbonDur = useRef(FLIP_TIME)

    useEffect(() => {
        if (!busy.current) bookX.set(offsetFor(spreadRef.current))
    }, [pageW, L])

    const first = useRef(true)
    useEffect(() => {
        if (first.current) {
            first.current = false
            return
        }
        const s = clampS(startSpread)
        spreadRef.current = s
        setSpread(s)
        rots.forEach((r, i) => r.set(i < s ? -180 : 0))
        bookX.set(offsetFor(s))
    }, [startSpread, rots])

    // Stiff (3D) turn, used for covers and for closing the book
    const flipLeaf = (i: number, target: number, dur: number) =>
        new Promise<void>((resolve) => {
            pending.current[i]?.()
            let done = false
            const finish = () => {
                if (done) return
                done = true
                if (pending.current[i] === finish) delete pending.current[i]
                busy.current--
                resolve()
            }
            pending.current[i] = finish
            busy.current++
            animate(rots[i], target, {
                ...(reduce ? { duration: 0 } : { duration: dur, ease: EASE }),
                onComplete: finish,
            })
        })

    // Soft (folding) page turns
    const [fold, setFoldState] = useState<Fold | null>(null)
    const foldRef = useRef<Fold | null>(null)
    const setFold = (f: Fold | null) => {
        foldRef.current = f
        setFoldState(f)
    }
    const foldAnim = useRef<(() => void) | null>(null)
    const target = useRef<Pt>({ x: 0, y: 0 })
    const press = useRef<{
        id: number
        x0: number
        y0: number
        dx: number
        dy: number
        t0: number
        base: Pt
        dragged: boolean
        lx: number
        lt: number
        vx: number
    } | null>(null)

    const cornerPt = (f: { side: number; corner: Corner }): Pt => ({
        x: f.side * dims.current.W,
        y: f.corner === "bottom" ? dims.current.H : 0,
    })

    // Paper does not stretch: the corner stays within reach of the spine
    const constrain = (q: Pt, f: { corner: Corner }): Pt => {
        const { W, H } = dims.current
        const D = Math.hypot(W, H)
        const near = f.corner === "bottom" ? { x: 0, y: H } : { x: 0, y: 0 }
        const far = f.corner === "bottom" ? { x: 0, y: 0 } : { x: 0, y: H }
        let r = { ...q }
        for (let k = 0; k < 2; k++) {
            r = clampR(r, near, W)
            r = clampR(r, far, D)
        }
        r.y = f.corner === "bottom" ? Math.min(r.y, H) : Math.max(r.y, 0)
        return r
    }

    const startFold = (
        leaf: number,
        side: 1 | -1,
        corner: Corner,
        mode: Fold["mode"]
    ): Fold => {
        const f: Fold = {
            leaf,
            side,
            corner,
            px: motionValue(0),
            py: motionValue(0),
            mode,
        }
        const c = cornerPt(f)
        f.px.set(c.x)
        f.py.set(c.y)
        target.current = c
        setFold(f)
        return f
    }

    const endFoldNow = () => {
        if (foldAnim.current) foldAnim.current()
        foldAnim.current = null
        if (foldRef.current) setFold(null)
    }

    const runTurn = (f: Fold, commit: boolean) =>
        new Promise<void>((resolve) => {
            const { W, H } = dims.current
            f.mode = "anim"
            const P0 = { x: f.px.get(), y: f.py.get() }
            const C = cornerPt(f)
            const E = commit ? { x: -C.x, y: C.y } : C
            const sy = f.corner === "bottom" ? -1 : 1
            const lift = commit ? H * 0.12 : 0
            const dist = Math.hypot(E.x - P0.x, E.y - P0.y) / (2 * W)
            const duration = reduce
                ? 0
                : commit
                  ? Math.max(0.35, 0.9 * dist)
                  : Math.max(0.2, 0.55 * dist)
            busy.current++
            let done = false
            const finish = () => {
                if (done) return
                done = true
                busy.current--
                if (commit) rots[f.leaf].set(f.side > 0 ? -180 : 0)
                if (foldAnim.current === cancel) foldAnim.current = null
                if (foldRef.current === f) setFold(null)
                resolve()
            }
            const prog = motionValue(0)
            const ctl = animate(prog, 1, {
                duration,
                ease: commit ? [0.42, 0, 0.24, 1] : [0.2, 0.7, 0.3, 1],
                onUpdate: (u: number) => {
                    const q = constrain(
                        {
                            x: P0.x + (E.x - P0.x) * u,
                            y:
                                P0.y +
                                (E.y - P0.y) * u +
                                sy * lift * Math.sin(Math.PI * u),
                        },
                        f
                    )
                    f.px.set(q.x)
                    f.py.set(q.y)
                },
                onComplete: finish,
            })
            const cancel = () => {
                ctl.stop()
                finish()
            }
            foldAnim.current = cancel
        })

    // Corner follows its target softly, and keeps bending while the page is held
    useEffect(() => {
        if (!fold) return
        let raf = 0
        let last = performance.now()
        const tick = (now: number) => {
            const f = foldRef.current
            if (!f || f !== fold || f.mode === "anim") return
            const dt = Math.min(0.05, (now - last) / 1000)
            last = now
            let t = target.current
            const pr = press.current
            if (f.mode === "press" && pr) {
                const held = Math.min(1, (now - pr.t0) / 1700)
                const h = 1 - Math.pow(1 - held, 2)
                const { W, H } = dims.current
                t = {
                    x: pr.base.x + pr.dx * 1.15 - f.side * W * 0.5 * h,
                    y:
                        pr.base.y +
                        pr.dy * 1.15 +
                        (f.corner === "bottom" ? -1 : 1) * H * 0.07 * h,
                }
            }
            const c = constrain(t, f)
            const a = 1 - Math.exp(-dt * (f.mode === "press" ? 15 : 10))
            f.px.set(f.px.get() + (c.x - f.px.get()) * a)
            f.py.set(f.py.get() + (c.y - f.py.get()) * a)
            raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf)
    }, [fold])

    const stepAsync = async (dir: 1 | -1) => {
        const cur = foldRef.current
        if (busy.current || (cur && cur.mode !== "peek")) return
        const s = spreadRef.current
        const leaf = dir > 0 ? s : s - 1
        if (leaf < 0 || leaf >= L) return
        const ns = s + dir
        if (!leaves[leaf].paper) {
            if (cur) endFoldNow()
            spreadRef.current = ns
            setSpread(ns)
            animate(
                bookX,
                offsetFor(ns),
                reduce ? { duration: 0 } : { duration: FLIP_TIME, ease: EASE }
            )
            await flipLeaf(leaf, dir > 0 ? -180 : 0, FLIP_TIME)
            return
        }
        let f = cur
        if (!f || f.leaf !== leaf || f.side !== dir) {
            if (f) endFoldNow()
            f = startFold(leaf, dir, "bottom", "anim")
        }
        spreadRef.current = ns
        setSpread(ns)
        await runTurn(f, true)
    }

    const goTo = async (targetSpread: number, fast = false) => {
        const t = clampS(targetSpread)
        if (t > spreadRef.current) {
            while (spreadRef.current < t) {
                const before = spreadRef.current
                await stepAsync(1)
                if (spreadRef.current === before) break
            }
            return
        }
        if (t < spreadRef.current) {
            // Close the turned stack together, like shutting a book by its cover
            endFoldNow()
            const s = spreadRef.current
            const dur = fast ? 0.6 : FLIP_TIME
            ribbonDur.current = dur
            spreadRef.current = t
            setSpread(t)
            animate(
                bookX,
                offsetFor(t),
                reduce ? { duration: 0 } : { duration: dur, ease: EASE }
            )
            const jobs: Promise<void>[] = []
            for (let i = t; i < s; i++) jobs.push(flipLeaf(i, 0, dur))
            await Promise.all(jobs)
            ribbonDur.current = FLIP_TIME
        }
    }

    // Critically damped, so the cover settles without a bounce either way
    const lift = (deg: number) => {
        if (spreadRef.current !== 0) return
        animate(
            rots[0],
            -deg,
            reduce
                ? { duration: 0 }
                : { type: "spring", stiffness: 170, damping: 27, restDelta: 0.01 }
        )
    }

    const bookRef = useRef<HTMLDivElement>(null)
    const coverRef = useRef<HTMLDivElement>(null)

    useImperativeHandle(ref, () => ({
        goTo,
        step: (dir: 1 | -1) => {
            stepAsync(dir)
        },
        lift,
        coverRect: () => coverRef.current?.getBoundingClientRect() ?? null,
    }))

    // Pointer: hover a corner to lift it, press to pinch, drag to turn
    const [cursor, setCursor] = useState("default")
    const downOutside = useRef(false)
    const coverDrag = useRef<{
        id: number
        x0: number
        dir: 1 | -1
        leaf: number
        active: boolean
        p: number
        lastX: number
        lastT: number
        v: number
        span: number
    } | null>(null)

    const toLocal = (e: { clientX: number; clientY: number }) => {
        const r = bookRef.current?.getBoundingClientRect()
        const { pageW: pw, inset: ins } = dims.current
        if (!r) return { x: 0, y: 0, sc: 1 }
        const sc = r.width / (2 * pw) || 1
        return {
            x: (e.clientX - r.left) / sc - pw,
            y: (e.clientY - r.top) / sc - ins,
            sc,
        }
    }

    const hit = (q: Pt) => {
        const { W, H, inset: ins } = dims.current
        const s = spreadRef.current
        const side: 1 | -1 = q.x >= 0 ? 1 : -1
        const leaf = side > 0 ? s : s - 1
        const exists = leaf >= 0 && leaf < L
        const onPage = Math.abs(q.x) <= W + ins && q.y >= -ins && q.y <= H + ins
        const paper = exists && leaves[leaf].paper
        const zone =
            paper &&
            onPage &&
            Math.abs(q.x) > W * 0.76 &&
            (q.y < H * 0.18 || q.y > H * 0.82)
        const corner: Corner = q.y < H / 2 ? "top" : "bottom"
        return { side, leaf, exists, paper, onPage, zone, corner }
    }

    const peekTarget = (q: Pt, f: Fold): Pt => {
        const C = cornerPt(f)
        const { W } = dims.current
        let t = { x: C.x + (q.x - C.x) * 0.6, y: C.y + (q.y - C.y) * 0.6 }
        const minPeel = W * 0.08
        if (Math.hypot(t.x - C.x, t.y - C.y) < minPeel) {
            const dx = -f.side
            const dy = f.corner === "bottom" ? -0.7 : 0.7
            const m = Math.hypot(dx, dy)
            t = { x: C.x + (dx / m) * minPeel, y: C.y + (dy / m) * minPeel }
        }
        return t
    }

    const onPointerDown = (e: React.PointerEvent) => {
        if (!interactive || e.button !== 0) return
        downOutside.current = false
        if (busy.current) return
        const q = toLocal(e)
        const h = hit(q)
        if (!h.exists || !h.onPage) {
            downOutside.current = true
            return
        }
        if (!h.paper) {
            if (foldRef.current) endFoldNow()
            coverDrag.current = {
                id: e.pointerId,
                x0: e.clientX,
                dir: h.side,
                leaf: h.leaf,
                active: false,
                p: 0,
                lastX: e.clientX,
                lastT: performance.now(),
                v: 0,
                span: dims.current.pageW * q.sc * 1.6,
            }
            return
        }
        let f = foldRef.current
        if (f && f.mode === "anim") return
        const now = performance.now()
        let base: Pt
        if (
            !f ||
            f.leaf !== h.leaf ||
            f.side !== h.side ||
            f.corner !== h.corner
        ) {
            if (f) endFoldNow()
            const C = cornerPt({ side: h.side, corner: h.corner })
            const { W } = dims.current
            base = {
                x: C.x - h.side * W * 0.06,
                y: C.y + (h.corner === "bottom" ? -1 : 1) * W * 0.04,
            }
            press.current = {
                id: e.pointerId,
                x0: q.x,
                y0: q.y,
                dx: 0,
                dy: 0,
                t0: now,
                base,
                dragged: false,
                lx: q.x,
                lt: now,
                vx: 0,
            }
            f = startFold(h.leaf, h.side, h.corner, "press")
        } else {
            base = { x: f.px.get(), y: f.py.get() }
            press.current = {
                id: e.pointerId,
                x0: q.x,
                y0: q.y,
                dx: 0,
                dy: 0,
                t0: now,
                base,
                dragged: false,
                lx: q.x,
                lt: now,
                vx: 0,
            }
            f.mode = "press"
        }
        bookRef.current?.setPointerCapture?.(e.pointerId)
        setCursor("grabbing")
    }

    const onPointerMove = (e: React.PointerEvent) => {
        if (!interactive) return
        const cd = coverDrag.current
        if (cd) {
            if (cd.id !== e.pointerId) return
            const s = spreadRef.current
            const can = cd.dir === 1 ? s < L : s > 0
            if (!can) return
            const dx = e.clientX - cd.x0
            if (!cd.active) {
                if (Math.abs(dx) < 6) return
                cd.active = true
                bookRef.current?.setPointerCapture?.(e.pointerId)
                pending.current[cd.leaf]?.()
            }
            const now = performance.now()
            cd.v = (e.clientX - cd.lastX) / Math.max(1, now - cd.lastT)
            cd.lastX = e.clientX
            cd.lastT = now
            const pr = Math.max(
                0,
                Math.min(1, (cd.dir === 1 ? -dx : dx) / cd.span)
            )
            cd.p = pr
            rots[cd.leaf].set(cd.dir === 1 ? -180 * pr : -180 + 180 * pr)
            const from = offsetFor(s)
            const to = offsetFor(s + cd.dir)
            bookX.set(from + (to - from) * pr)
            return
        }
        const q = toLocal(e)
        const pr = press.current
        if (pr && pr.id === e.pointerId) {
            const now = performance.now()
            const dx = q.x - pr.x0
            const dy = q.y - pr.y0
            if (!pr.dragged && Math.hypot(dx, dy) > 6) pr.dragged = true
            pr.vx = (q.x - pr.lx) / Math.max(1, now - pr.lt)
            pr.lx = q.x
            pr.lt = now
            pr.dx = dx
            pr.dy = dy
            return
        }
        const h = hit(q)
        if (e.pointerType !== "mouse" || busy.current) {
            setCursor(h.exists && h.onPage ? "pointer" : "default")
            return
        }
        const f = foldRef.current
        if (f && f.mode === "anim") return
        if (h.zone) {
            if (
                !f ||
                f.leaf !== h.leaf ||
                f.side !== h.side ||
                f.corner !== h.corner
            ) {
                if (f) endFoldNow()
                const nf = startFold(h.leaf, h.side, h.corner, "peek")
                target.current = peekTarget(q, nf)
            } else target.current = peekTarget(q, f)
            setCursor("grab")
        } else {
            if (f && f.mode === "peek") runTurn(f, false)
            setCursor(h.exists && h.onPage ? "pointer" : "default")
        }
    }

    const onPointerUp = (e: React.PointerEvent) => {
        if (!interactive) return
        if (downOutside.current) {
            downOutside.current = false
            if (e.type === "pointerup") onOutside?.()
            return
        }
        const cd = coverDrag.current
        if (cd) {
            if (cd.id !== e.pointerId) return
            coverDrag.current = null
            if (!cd.active) {
                stepAsync(cd.dir)
                return
            }
            const flick = cd.dir === 1 ? cd.v < -0.5 : cd.v > 0.5
            const back = cd.dir === 1 ? cd.v > 0.5 : cd.v < -0.5
            const commit = !back && (cd.p > 0.33 || flick)
            const s = spreadRef.current
            const ns = commit ? s + cd.dir : s
            spreadRef.current = ns
            setSpread(ns)
            const tgt = commit
                ? cd.dir === 1
                    ? -180
                    : 0
                : cd.dir === 1
                  ? 0
                  : -180
            const dur = FLIP_TIME * (commit ? 1 - cd.p * 0.5 : 0.4 + cd.p)
            flipLeaf(cd.leaf, tgt, dur)
            animate(
                bookX,
                offsetFor(ns),
                reduce ? { duration: 0 } : { duration: dur, ease: EASE }
            )
            return
        }
        const pr = press.current
        if (!pr || pr.id !== e.pointerId) return
        press.current = null
        const f = foldRef.current
        setCursor("pointer")
        if (!f) return
        const tap =
            e.type === "pointerup" &&
            !pr.dragged &&
            performance.now() - pr.t0 < 300
        const P = { x: f.px.get(), y: f.py.get() }
        const toward = f.side > 0 ? -pr.vx : pr.vx
        const commit =
            tap || (toward > -0.45 && (P.x * f.side < 0 || toward > 0.45))
        if (commit) {
            spreadRef.current += f.side
            setSpread(spreadRef.current)
        }
        runTurn(f, commit)
    }

    const onPointerLeave = () => {
        const f = foldRef.current
        if (f && f.mode === "peek") runTurn(f, false)
    }

    // Faces
    const renderFace = (
        f: FaceSpec,
        side: "front" | "back",
        shadow?: string
    ) => {
        const coverR =
            side === "front"
                ? "2px " + outerR + "px " + outerR + "px 2px"
                : outerR + "px 2px 2px " + outerR + "px"
        switch (f.kind) {
            case "coverOut":
                return (
                    <Leather
                        look={look}
                        pageW={pageW}
                        radius={coverR}
                        shadow={shadow}
                    >
                        {f.title && look.coverText ? (
                            <div
                                style={{
                                    position: "absolute",
                                    inset: 0,
                                    paddingLeft: pageW * 0.06,
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <Deboss look={look} size={pageW * 0.075} />
                            </div>
                        ) : null}
                        <div
                            style={{
                                position: "absolute",
                                inset: 0,
                                borderRadius: coverR,
                                background:
                                    "linear-gradient(155deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0) 38%, rgba(0,0,0,0) 62%, rgba(0,0,0,0.14) 100%)",
                                boxShadow:
                                    "inset 0 0 0 1px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.10), inset 0 0 6px rgba(0,0,0,0.18)",
                            }}
                        />
                        <div
                            style={{
                                position: "absolute",
                                top: 0,
                                bottom: 0,
                                [side === "front" ? "left" : "right"]:
                                    pageW * 0.055,
                                width: Math.max(1, pageW * 0.006),
                                background:
                                    "linear-gradient(to " +
                                    (side === "front" ? "right" : "left") +
                                    ", rgba(0,0,0,0.24), rgba(255,255,255,0.08))",
                            }}
                        />
                        <div
                            style={{
                                position: "absolute",
                                top: 0,
                                bottom: 0,
                                [side === "front" ? "left" : "right"]: 0,
                                width: pageW * 0.05,
                                background:
                                    "linear-gradient(to " +
                                    (side === "front" ? "right" : "left") +
                                    ", rgba(0,0,0,0.25), rgba(0,0,0,0))",
                            }}
                        />
                    </Leather>
                )
            case "coverIn":
                return (
                    <Leather
                        look={look}
                        pageW={pageW}
                        radius={coverR}
                        shadow={shadow}
                    >
                        <div
                            style={{
                                position: "absolute",
                                top: inset,
                                bottom: inset,
                                [f.side === "front" ? "left" : "right"]: 0,
                                [f.side === "front" ? "right" : "left"]: inset,
                            }}
                        >
                            <Paper
                                look={look}
                                pageW={pageW}
                                side={f.side}
                                color={look.endpaperColor}
                                dots={false}
                            />
                        </div>
                    </Leather>
                )
            case "blank":
                return <Paper look={look} pageW={pageW} side={side} />
            case "note": {
                const nf = Math.max(4, pageW * 0.034)
                const line: React.CSSProperties = {
                    height: 0,
                    borderBottom:
                        Math.max(0.6, pageW * 0.0022) +
                        "px dotted " +
                        look.noteColor,
                    opacity: 0.5,
                    marginTop: nf * 2.1,
                }
                return (
                    <Paper look={look} pageW={pageW} side={side} dots={false}>
                        <div
                            style={{
                                position: "absolute",
                                left: "16%",
                                right: "14%",
                                top: "16%",
                            }}
                        >
                            <div
                                style={{
                                    fontFamily: SERIF,
                                    ...(look.noteFont || {}),
                                    fontSize: nf,
                                    lineHeight: 1.3,
                                    color: look.noteColor,
                                    userSelect: "none",
                                }}
                            >
                                {look.noteText}
                            </div>
                            <div style={line} />
                            <div style={line} />
                            <div style={line} />
                            <div style={line} />
                        </div>
                    </Paper>
                )
            }
            case "art": {
                const a = f.art
                const img: Img | undefined = a.image
                const size = Math.max(10, Math.min(100, a.size ?? 80))
                return (
                    <Paper look={look} pageW={pageW} side={side}>
                        {img?.src ? (
                            <div
                                style={{
                                    position: "absolute",
                                    inset: "7%",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    pointerEvents: "none",
                                }}
                            >
                                <img
                                    src={img.src}
                                    srcSet={img.srcSet}
                                    alt={a.alt || img.alt || ""}
                                    draggable={false}
                                    style={{
                                        maxWidth: size + "%",
                                        maxHeight: size + "%",
                                        objectFit: "contain",
                                        mixBlendMode: "multiply",
                                        transform:
                                            "translate(" +
                                            (a.x ?? 0) +
                                            "%, " +
                                            (a.y ?? 0) +
                                            "%) rotate(" +
                                            (a.tilt ?? 0) +
                                            "deg)",
                                        userSelect: "none",
                                    }}
                                />
                            </div>
                        ) : null}
                    </Paper>
                )
            }
        }
    }

    // Layout
    const paperBox = { left: pageW, top: inset, width: W, height: H }
    const coverBox = { left: pageW, top: 0, width: pageW, height: pageH }
    const ribbonTr = reduce
        ? { duration: 0 }
        : { duration: ribbonDur.current, ease: EASE }

    const rw = Math.max(3, pageW * 0.042)
    const tail = pageH * 0.095
    // The ribbon always hangs from a side that has pages lying flat:
    // the closed book, the left stack when the back cover is the only thing
    // on the right, and the right stack otherwise.
    const ribbonLeft =
        spread === 0
            ? pageW + pageW * 0.12
            : spread === L
              ? pageW - pageW * 0.12 - rw
              : spread === L - 1
                ? pageW - rw - pageW * 0.012
                : pageW + pageW * 0.012

    const label =
        spread === 0
            ? "Sketchbook, closed."
            : spread === L
              ? "Sketchbook, back cover."
              : "Spread " + spread + " of " + (L - 1) + "."

    const fl = fold ? leaves[fold.leaf] : null

    return (
        <motion.div
            ref={bookRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={onPointerLeave}
            style={{
                position: "relative",
                width: pageW * 2,
                height: pageH,
                x: bookX,
                flexShrink: 0,
                perspective: persp,
                perspectiveOrigin: pOrigin,
                cursor: interactive ? cursor : "inherit",
                touchAction: interactive ? "none" : "auto",
                userSelect: "none",
                WebkitUserSelect: "none",
            }}
        >
            <motion.div
                initial={false}
                animate={{ left: ribbonLeft }}
                transition={ribbonTr}
                style={{
                    position: "absolute",
                    z: paperZ,
                    top: pageH - inset * 3,
                    width: rw,
                    height: tail + inset * 3,
                    background:
                        "linear-gradient(90deg, rgba(0,0,0,0.2), rgba(255,255,255,0.14) 45%, rgba(0,0,0,0.14)), " +
                        look.ribbonColor,
                    clipPath:
                        "polygon(0 0, 100% 0, 100% 100%, 50% calc(100% - " +
                        rw * 0.9 +
                        "px), 0 100%)",
                    pointerEvents: "none",
                }}
            />
            {leaves.map((leaf, i) => {
                const isFront = i === 0
                const isBack = i === L - 1
                // Each cover carries the book's shadow on the face that lies on the
                // table, so the shadow is only ever where a board is lying.
                return (
                    <Leaf
                        key={i + (leaf.paper ? "p" : "c")}
                        rot={rots[i]}
                        index={i}
                        count={L}
                        hidden={fold ? fold.leaf === i : false}
                        box={leaf.paper ? paperBox : coverBox}
                        z={isBack ? backBoardZ : leaf.paper ? paperZ : undefined}
                        edge={leaf.paper ? undefined : boardT}
                        edgeColor={look.coverColor}
                        edgeInset={outerR * 0.7}
                        front={renderFace(
                            leaf.front,
                            "front",
                            isFront
                                ? CONTACT_SHADOW
                                : isBack
                                  ? TABLE_SHADOW
                                  : undefined
                        )}
                        back={renderFace(
                            leaf.back,
                            "back",
                            isFront
                                ? TABLE_SHADOW
                                : isBack
                                  ? CONTACT_SHADOW
                                  : undefined
                        )}
                    />
                )
            })}
            <motion.div
                aria-hidden="true"
                style={{
                    position: "absolute",
                    left: pageW + W,
                    top: inset,
                    height: H,
                    width: blockT,
                    z: paperZ,
                    originX: 0,
                    originY: 0.5,
                    rotateY: 90,
                    zIndex: 2,
                    backfaceVisibility: "hidden",
                    WebkitBackfaceVisibility: "hidden",
                    background:
                        "repeating-linear-gradient(to right, rgba(70,58,40,0.10) 0px, rgba(70,58,40,0.10) 1px, rgba(0,0,0,0) 1px, rgba(0,0,0,0) 2.5px), linear-gradient(to right, rgba(60,50,35,0.06), rgba(60,50,35,0.16)), " +
                        look.paperColor,
                    pointerEvents: "none",
                }}
            />
            {fold && fl ? (
                <FoldLayer
                    key={fold.leaf + "-" + fold.side + "-" + fold.corner}
                    fold={fold}
                    W={W}
                    H={H}
                    left={pageW}
                    top={inset}
                    z={L + 6}
                    staticFace={
                        fold.side > 0
                            ? renderFace(fl.front, "front")
                            : renderFace(fl.back, "back")
                    }
                    flapFace={
                        fold.side > 0
                            ? renderFace(fl.back, "back")
                            : renderFace(fl.front, "front")
                    }
                />
            ) : null}
            <div
                ref={coverRef}
                style={{
                    position: "absolute",
                    ...coverBox,
                    visibility: "hidden",
                    pointerEvents: "none",
                }}
            />
            {interactive ? (
                <div
                    aria-live="polite"
                    style={{
                        position: "absolute",
                        width: 1,
                        height: 1,
                        overflow: "hidden",
                        clip: "rect(0 0 0 0)",
                        whiteSpace: "nowrap",
                    }}
                >
                    {label}
                </div>
            ) : null}
        </motion.div>
    )
})

// Opened view: the book grows out of its place over a blurred, shaded page

function Overlay({
    pages,
    look,
    startLift,
    getRect,
    onClosed,
    blur,
    shade,
}: {
    pages: Art[]
    look: Look
    startLift: number
    getRect: () => DOMRect | null
    onClosed: () => void
    blur: number
    shade: number
}) {
    const reduce = useReducedMotion()
    const [vp, setVp] = useState(() => ({
        w: window.innerWidth,
        h: window.innerHeight,
    }))
    useEffect(() => {
        const onResize = () =>
            setVp({ w: window.innerWidth, h: window.innerHeight })
        window.addEventListener("resize", onResize)
        return () => window.removeEventListener("resize", onResize)
    }, [])
    const pageH = Math.max(
        120,
        Math.min(vp.h * 0.78, (vp.w * 0.9) / (2 * PAGE_RATIO))
    )
    const pageHRef = useRef(pageH)
    pageHRef.current = pageH
    const openTo = pages && pages.length > 0 ? 2 : 1

    const book = useRef<BookHandle>(null)
    const closeBtn = useRef<HTMLButtonElement>(null)
    const wx = useMemo(() => motionValue(0), [])
    const wy = useMemo(() => motionValue(0), [])
    const ws = useMemo(() => motionValue(1), [])
    const bg = useMemo(() => motionValue(0), [])
    const view = useMemo(() => motionValue(0), [])
    const phase = useRef<"opening" | "open" | "closing">("opening")

    const fromTile = () => {
        const r = getRect()
        if (!r || r.height === 0) return { x: 0, y: 0, s: 0.4 }
        return {
            x: r.left + r.width / 2 - window.innerWidth / 2,
            y: r.top + r.height / 2 - window.innerHeight / 2,
            s: r.height / pageHRef.current,
        }
    }

    useLayoutEffect(() => {
        const f = fromTile()
        wx.set(f.x)
        wy.set(f.y)
        ws.set(f.s)
        const t = reduce ? { duration: 0 } : { duration: 0.6, ease: EASE }
        animate(bg, 1, reduce ? { duration: 0 } : { duration: 0.4 })
        Promise.all([
            animate(wx, 0, t),
            animate(wy, 0, t),
            animate(ws, 1, t),
            animate(view, 1, t),
        ]).then(async () => {
            if (phase.current !== "opening") return
            await book.current?.goTo(openTo)
            if (phase.current === "opening") phase.current = "open"
        })
        closeBtn.current?.focus({ preventScroll: true })
    }, [])

    const close = useCallback(async () => {
        if (phase.current === "closing") return
        phase.current = "closing"
        await book.current?.goTo(0, true)
        const f = fromTile()
        const t = reduce ? { duration: 0 } : { duration: 0.5, ease: EASE }
        animate(bg, 0, t)
        await Promise.all([
            animate(wx, f.x, t),
            animate(wy, f.y, t),
            animate(ws, f.s, t),
            animate(view, 0, t),
        ])
        onClosed()
    }, [onClosed, reduce])

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault()
                close()
            } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault()
                if (phase.current !== "closing")
                    book.current?.step(e.key === "ArrowRight" ? 1 : -1)
            } else if (e.key === "Tab") {
                e.preventDefault()
                closeBtn.current?.focus()
            }
        }
        let acc = 0
        let lock = 0
        const onWheel = (e: WheelEvent) => {
            e.preventDefault()
            if (phase.current === "closing") return
            const d =
                Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
            const now = performance.now()
            if (now < lock) return
            acc += d
            if (Math.abs(acc) > 50) {
                book.current?.step(acc > 0 ? 1 : -1)
                acc = 0
                lock = now + 700
            }
        }
        const html = document.documentElement
        const prev = html.style.overflow
        html.style.overflow = "hidden"
        window.addEventListener("keydown", onKey)
        window.addEventListener("wheel", onWheel, { passive: false })
        return () => {
            html.style.overflow = prev
            window.removeEventListener("keydown", onKey)
            window.removeEventListener("wheel", onWheel)
        }
    }, [close])

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Sketchbook"
            style={{ position: "fixed", inset: 0, zIndex: 2147483000 }}
        >
            <motion.div
                onClick={close}
                style={{
                    position: "absolute",
                    inset: 0,
                    opacity: bg,
                    background: "rgba(16, 16, 14, " + shade + ")",
                    backdropFilter: "blur(" + blur + "px)",
                    WebkitBackdropFilter: "blur(" + blur + "px)",
                }}
            />
            <div
                style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    pointerEvents: "none",
                }}
            >
                <motion.div
                    style={{ x: wx, y: wy, scale: ws, pointerEvents: "auto" }}
                >
                    <Book
                        ref={book}
                        pageH={pageH}
                        pages={pages}
                        look={look}
                        startSpread={0}
                        startLift={startLift}
                        interactive
                        tile={false}
                        view={view}
                        onOutside={close}
                    />
                </motion.div>
            </div>
            <motion.button
                ref={closeBtn}
                type="button"
                aria-label="Close sketchbook"
                onClick={close}
                style={{
                    opacity: bg,
                    position: "absolute",
                    top: 24,
                    right: 24,
                    width: 48,
                    height: 48,
                    padding: 0,
                    borderRadius: 24,
                    border: "1px solid rgba(255,255,255,0.08)",
                    background: "rgba(36, 36, 34, 0.72)",
                    color: "#F4F1EA",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    backdropFilter: "blur(8px)",
                    WebkitBackdropFilter: "blur(8px)",
                }}
            >
                <svg
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                    aria-hidden="true"
                >
                    <path
                        d="M3 3L15 15M15 3L3 15"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                    />
                </svg>
            </motion.button>
        </div>,
        document.body
    )
}

export function Sketchbook(props: SketchbookProps) {
    const {
        pages = [],
        coverColor = "#33473C",
        coverText = "Sketchbook",
        coverFont,
        debossColor = "rgba(0, 0, 0, 0.3)",
        debossDepth = 1,
        grain = 26,
        ribbonColor = "#8F8573",
        paperColor = "#F6F2E8",
        endpaperColor = "#ECE5D5",
        dotColor = "rgba(70, 62, 50, 0.16)",
        dotSpacing = 3.6,
        noteText = "In case of loss, please return to:",
        noteFont,
        noteColor = "#5B574F",
        bookSize = 78,
        hoverAngle = 30,
        backdropBlur = 10,
        backdropShade = 0.45,
        texture,
        className,
        style,
    } = props
    const textureUrl = texture === undefined ? LEATHER_URL || null : texture

    const rootRef = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState({ w: 560, h: 420 })
    useEffect(() => {
        const el = rootRef.current
        if (!el || typeof ResizeObserver === "undefined") return
        const ro = new ResizeObserver(([e]) => {
            const r = e.contentRect
            if (r.width > 0 && r.height > 0)
                setSize({ w: r.width, h: r.height })
        })
        ro.observe(el)
        return () => ro.disconnect()
    }, [])

    const look: Look = useMemo(
        () => ({
            coverColor,
            grain,
            texture: textureUrl,
            paperColor,
            endpaperColor,
            dotColor,
            dotSpacing,
            ribbonColor,
            coverText,
            coverFont,
            debossColor,
            debossDepth,
            noteText,
            noteFont,
            noteColor,
        }),
        [
            coverColor,
            grain,
            textureUrl,
            paperColor,
            endpaperColor,
            dotColor,
            dotSpacing,
            ribbonColor,
            coverText,
            coverFont,
            debossColor,
            debossDepth,
            noteText,
            noteFont,
            noteColor,
        ]
    )

    const pageH = Math.max(
        40,
        Math.min(
            (size.h * bookSize) / 100,
            size.h * 0.86,
            (size.w * 0.82) / PAGE_RATIO
        )
    )

    const tileBook = useRef<BookHandle>(null)
    const [open, setOpen] = useState(false)
    const liftRef = useRef(0)
    const startLift = useRef(0)

    const doLift = (deg: number) => {
        liftRef.current = deg
        tileBook.current?.lift(deg)
    }
    const openBook = () => {
        if (open) return
        startLift.current = liftRef.current
        setOpen(true)
        doLift(0)
    }
    const getRect = useCallback(() => tileBook.current?.coverRect() ?? null, [])
    const onClosed = useCallback(() => {
        setOpen(false)
        rootRef.current?.focus({ preventScroll: true })
    }, [])

    return (
        <>
            <div
                ref={rootRef}
                className={className}
                role="button"
                tabIndex={0}
                aria-label="Open the sketchbook"
                aria-haspopup="dialog"
                onClick={openBook}
                onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault()
                        openBook()
                    }
                }}
                onPointerEnter={(e) => {
                    if (!open && e.pointerType === "mouse") doLift(hoverAngle)
                }}
                onPointerLeave={() => {
                    if (!open) doLift(0)
                }}
                style={{
                    position: "relative",
                    width: "100%",
                    height: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    outline: "none",
                    WebkitTapHighlightColor: "transparent",
                    ...style,
                }}
            >
                <div
                    style={{
                        display: "flex",
                        opacity: open ? 0 : 1,
                        transform: "translateY(" + -pageH * 0.045 + "px)",
                    }}
                >
                    <Book
                        ref={tileBook}
                        pageH={pageH}
                        pages={pages}
                        look={look}
                        startSpread={0}
                        interactive={false}
                        tile
                    />
                </div>
            </div>
            {open ? (
                <Overlay
                    pages={pages}
                    look={look}
                    startLift={startLift.current}
                    getRect={getRect}
                    onClosed={onClosed}
                    blur={backdropBlur}
                    shade={backdropShade}
                />
            ) : null}
        </>
    )
}

export default Sketchbook
