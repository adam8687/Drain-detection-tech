import dimensions from '../lib/design-assets.json';
// Preserve each exported SVG's natural bounds, including its baked-in shadows.
// `animated` loads the sibling `-animated.svg`; motion inside an <img> SVG can't see the page's reduced-motion CSS, so the still file is swapped in instead.
export default function DesignAsset({file,alt='',className,animated=false}:{file:keyof typeof dimensions;alt?:string;className?:string;animated?:boolean}) {
  const size=dimensions[file];
  const still=`/images/design/${file}`;
  const img=<img src={animated?still.replace(/\.svg$/,'-animated.svg'):still} width={size.width} height={size.height} alt={alt} className={className} draggable={false} />;
  return animated?<picture><source media="(prefers-reduced-motion: reduce)" srcSet={still}/>{img}</picture>:img;
}
