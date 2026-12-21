# Sketchbook

![The sketchbook: the cover lifts on hover, then the book opens and its pages turn](docs/sketchbook-demo.gif)

A hardcover, pebbled-leather sketchbook component for React by [Mia Puljic](https://www.linkedin.com/in/miapuljic).

It shows a closed book whose cover lifts on hover. Click it and the book opens over a blurred backdrop, where you can flip through your artwork. Pages bend like paper and the covers turn like stiff boards. Use the arrow keys, scroll, click or drag a page corner to turn pages, and Escape or click outside to close.

## Install

You need React 18+ and framer-motion 11 or 12, plus a bundler that can import images (Vite, Next.js, webpack and Parcel all can).

```bash
npm install framer-motion
```

Then copy the `src` folder into your project, for example as `components/sketchbook`.

## Use it

The book fills its parent, so give the parent a width and height.

```tsx
import Sketchbook from "./components/sketchbook/Sketchbook"

export default function Page() {
    return (
        <div style={{ width: 560, height: 420 }}>
            <Sketchbook
                coverText="SKETCHBOOK"
                pages={[
                    { image: { src: "/art/plants.png" }, alt: "Plants" },
                    { image: { src: "/art/orchids.png" }, alt: "Orchids", size: 100 },
                ]}
            />
        </div>
    )
}
```

The first page is always the "In case of loss, please return to:" note, followed by your artwork, two pages per spread. Transparent PNGs look best.

## Options

| Prop | Default | What it does |
| --- | --- | --- |
| `pages` | `[]` | Artwork in order: `{ image: { src, srcSet?, alt? }, alt?, size?, x?, y?, tilt? }`. `size` is 10–100 (% of the page, default 80), `x`/`y` nudge it (−40 to 40 %), `tilt` rotates it (−15° to 15°). |
| `coverColor` | `#33473C` | Leather colour |
| `coverText` | `Sketchbook` | Debossed title on the cover (empty for none) |
| `coverFont` | Redaction, falling back to Georgia | CSS font styles for the title, e.g. `{ fontFamily: "Georgia", fontWeight: 700 }` |
| `debossColor` | `rgba(0,0,0,0.3)` | Title colour |
| `debossDepth` | `1` | How deep the title is pressed in (0–2) |
| `grain` | `26` | Pebble size (10–60) |
| `ribbonColor` | `#8F8573` | Bookmark ribbon |
| `paperColor` | `#F6F2E8` | Pages |
| `endpaperColor` | `#ECE5D5` | Inside of the covers |
| `dotColor` | `rgba(70,62,50,0.16)` | Dot grid |
| `dotSpacing` | `3.6` | Dot grid spacing (2–8, % of page width) |
| `noteText` | `In case of loss, please return to:` | First page text |
| `noteFont` | Redaction, falling back to Georgia | CSS font styles for the first page |
| `noteColor` | `#5B574F` | First page text colour |
| `bookSize` | `78` | Book height as % of the container (40–86) |
| `hoverAngle` | `30` | How far the cover lifts on hover, in degrees (0–60) |
| `backdropBlur` | `10` | Backdrop blur when open, in px |
| `backdropShade` | `0.45` | Backdrop darkness when open (0–0.9) |
| `texture` | bundled `leather.jpg` | Leather texture URL, or `null` for plain leather |
| `className`, `style` | | Applied to the outer element |

## License

MIT © [Mia Puljic](https://www.linkedin.com/in/miapuljic)
