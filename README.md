# Sketchbook

A hardcover, pebbled-leather sketchbook component for React, designed and built by [Mia Puljic](https://miapuljic.framer.website).

On the page it shows a closed book with a ribbon bookmark. When you hover, the front cover lifts. Click it and the book grows into an opened view over a blurred backdrop, where you can flip through your artwork. Pages bend and fold like paper and the covers turn like stiff boards.

- Turn pages with the arrow keys or the scroll wheel, by clicking a page, or by dragging a page corner.
- Close with Escape, the close button, or by clicking outside the book.
- Respects "reduce motion" settings.

## What you need

- React 18 or newer
- [framer-motion](https://www.npmjs.com/package/framer-motion) 11 or 12 (a regular npm package; it works on any React site, not just Framer)
- A bundler that can import images (Vite, Next.js, webpack and Parcel all can)

```bash
npm install framer-motion
```

## Add it to your project

Copy the `src` folder into your project (for example as `components/sketchbook`). It contains:

- `Sketchbook.tsx`: the component
- `leather.jpg`: the leather texture (a small seamless tile)
- `images.d.ts`: lets TypeScript import the `.jpg`

## Use it

The book fills its parent, so give the parent a width and height.

```tsx
import Sketchbook from "./components/sketchbook/Sketchbook"

export default function Page() {
    return (
        <div style={{ width: 560, height: 420 }}>
            <Sketchbook
                coverText="SKETCHBOOK"
                coverFont={{ fontFamily: "Georgia, serif", fontWeight: 700 }}
                pages={[
                    { image: { src: "/art/plants.png" }, alt: "Plants" },
                    { image: { src: "/art/orchids.png" }, alt: "Bathroom orchids", size: 100 },
                ]}
            />
        </div>
    )
}
```

The first page is always the "In case of loss, please return to:" note. Your artwork follows, two pages per spread. Transparent PNGs look best because they sit on the paper.

In Next.js (App Router), the component already starts with `"use client"`, so you can use it from server components.

## Options

| Prop | Default | What it does |
| --- | --- | --- |
| `pages` | `[]` | Artwork, in order: `{ image: { src, srcSet?, alt? }, alt?, size?, x?, y?, tilt? }`. `size` is 10–100 (% of the page, default 80), `x`/`y` nudge it (−40 to 40 %), `tilt` rotates it (−15° to 15°). |
| `coverColor` | `#33473C` | Leather colour |
| `coverText` | `Sketchbook` | Debossed title on the cover (empty for none) |
| `coverFont` | Redaction / Georgia | CSS font styles for the title, e.g. `{ fontFamily: "Georgia", fontWeight: 700 }` |
| `debossColor` | `rgba(0,0,0,0.3)` | Title colour |
| `debossDepth` | `1` | How deep the title is pressed in (0–2) |
| `grain` | `26` | Pebble size (10–60) |
| `ribbonColor` | `#8F8573` | Bookmark ribbon |
| `paperColor` | `#F6F2E8` | Pages |
| `endpaperColor` | `#ECE5D5` | Inside of the covers |
| `dotColor` | `rgba(70,62,50,0.16)` | Dot grid |
| `dotSpacing` | `3.6` | Dot grid spacing (2–8, % of page width) |
| `noteText` | `In case of loss, please return to:` | First page text |
| `noteFont` | Redaction / Georgia | CSS font styles for the first page |
| `noteColor` | `#5B574F` | First page text colour |
| `bookSize` | `78` | Book height as % of the container (40–86) |
| `hoverAngle` | `30` | How far the cover lifts on hover, in degrees (0–60) |
| `backdropBlur` | `10` | Backdrop blur when open, in px |
| `backdropShade` | `0.45` | Backdrop darkness when open (0–0.9) |
| `texture` | bundled `leather.jpg` | Leather texture URL, or `null` for plain leather |
| `className`, `style` | | Applied to the outer element |

## Notes

- The default fonts fall back to Georgia unless your site loads the Redaction font. Pass `coverFont` / `noteFont` to use your own.
- The opened view is rendered into `document.body` above everything else on the page.
- It needs a browser to open, but server rendering the closed book is fine.

## Credit and licence

Designed and built by [Mia Puljic](https://miapuljic.framer.website), UX & Product Designer.

Free to use, change and ship under the [MIT License](LICENSE), including in commercial work. The licence asks you to keep the copyright notice at the top of `Sketchbook.tsx`. If you use it on a site or in your portfolio, a credit and link back to Mia's portfolio is much appreciated.
