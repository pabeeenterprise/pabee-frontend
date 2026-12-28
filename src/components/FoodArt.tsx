// finalX (de-AI pass): a dish without a photo shows a food-type illustration instead of its first letter.
// The owner's own photo (imageUrl) always wins. Matching is by dish name first, then category.
import {
  CakeSlice, Coffee, Cookie, CupSoda, Drumstick, EggFried, IceCreamCone, Pizza, Sandwich, Soup, UtensilsCrossed, Wheat,
  type LucideIcon,
} from 'lucide-react';

const RULES: [RegExp, LucideIcon][] = [
  [/chai|tea|coffee|kaapi|cutting/i, Coffee],
  [/lassi|juice|soda|shake|sharbat|nimbu|lime|water|cola|drink|kokum|buttermilk|chaas/i, CupSoda],
  [/ice ?cream|kulfi|falooda/i, IceCreamCone],
  [/jalebi|gulab|halwa|cake|sweet|barfi|ladoo|laddu|shrikhand|basundi|dessert|kheer/i, CakeSlice],
  [/pizza/i, Pizza],
  [/chicken|mutton|kebab|tikka|egg ?roll|non.?veg/i, Drumstick],
  [/egg|omelette|anda|bhurji/i, EggFried],
  [/poha|upma|misal|usal|dal|soup|khichdi|sambar|rasam|curry|pav bhaji|bowl|sheera/i, Soup],
  [/pav|bun|burger|sandwich|dabeli|maska|toast|frankie|roll/i, Sandwich],
  [/samosa|vada|bhaji|bhajji|pakoda|pakora|kachori|cutlet|chakli|wada|fries|snack|chips/i, Cookie],
  [/dosa|idli|paratha|roti|chapati|thepla|puri|naan|uttapam|appe|thalipeeth/i, Wheat],
];

export function foodIcon(name = '', category = ''): LucideIcon {
  for (const [re, Icon] of RULES) if (re.test(name)) return Icon;
  for (const [re, Icon] of RULES) if (re.test(category)) return Icon;
  return UtensilsCrossed;
}

/** Fills its parent (give the parent a size and a background tint). */
export function FoodArt({ name, category, imageUrl, size = 'md', className = '' }: { name: string; category?: string; imageUrl?: string | null; size?: 'md' | 'lg'; className?: string }) {
  if (imageUrl) return <img src={imageUrl} alt={name} className="w-full h-full object-cover" />;
  const Icon = foodIcon(name, category);
  return (
    <span className={`w-full h-full grid place-items-center text-[#6B5434] ${className}`} data-testid="food-art" role="img" aria-label={name}>
      <Icon className={size === 'lg' ? 'w-16 h-16' : 'w-10 h-10'} strokeWidth={1.6} aria-hidden="true" />
    </span>
  );
}
