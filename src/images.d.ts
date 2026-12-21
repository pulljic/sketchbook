// Lets TypeScript accept `import leatherImage from "./leather.jpg"`.
// Vite, Next.js, webpack and Parcel all handle image imports; most also ship
// their own declaration for this, in which case this file is harmless.
declare module "*.jpg" {
    const src: any
    export default src
}
