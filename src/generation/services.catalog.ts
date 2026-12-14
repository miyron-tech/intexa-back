/**
 * Каталог услуг: пресеты, шаблоны промптов и настройки моделей — данными, а не кодом.
 * Позже переедет в БД, чтобы менять без деплоя.
 */

export const SERVICE_IDS = [
  'text_to_image',
  'marketplace_card',
  'product_shot',
  'avatar',
  'social_cover',
  'ad_creative',
  'presentation_visual',
  'video_ad',
  'content_optimization',
] as const;

export type ServiceId = (typeof SERVICE_IDS)[number];

export interface Preset {
  id: string;
  title: string;
  description: string;
  /** Англоязычная часть промпта, к ней добавляется описание товара от пользователя */
  prompt: string;
  /** Режим работает только с фото (видео: товар с фото в кадре) */
  requiresImage?: boolean;
  /** Подсказки запроса в интерфейсе: свои у каждого режима */
  suggestions?: string[];
}

export interface MarketplaceSpec {
  id: string;
  title: string;
  width: number;
  height: number;
  /** Подпись в интерфейсе: требования площадок меняются, значения нужно перепроверять */
  note: string;
}

export interface VideoModelOption {
  id: string;
  title: string;
  description: string;
  model: string;
  resolution: string;
  durations: number[];
  /** Цена за секунду в долларах — для оценки стоимости до запуска */
  usdPerSecond: number;
}

/** Правило цены видео: одно для главной, кабинета и сервера */
export interface VideoPriceRule {
  creditsPerSecond: number;
  /** Длина округляется вверх до кратного этому шагу */
  stepSeconds: number;
  /** Минимальная цена одного ролика */
  minCredits: number;
}

export interface ServiceDefinition {
  id: ServiceId;
  title: string;
  description: string;
  kind: 'image' | 'video' | 'text';
  /** Сколько исходных изображений принимает услуга */
  inputImages: { min: number; max: number; label: string };
  presets: Preset[];
  /** Сколько вариантов можно запросить за раз */
  maxOutputs: number;
  /** Минимум вариантов за запрос (Ad creatives: от 2 для A/B-теста) */
  minOutputs?: number;
  /** Каждый вариант получает свою композицию, а не повтор одного кадра */
  distinctVariants?: boolean;
  /** Подсказки запроса для режима, если у пресетов своих нет */
  suggestions?: string[];
  imageModel?: string;
  marketplaces?: MarketplaceSpec[];
  videoModels?: VideoModelOption[];
  aspectRatios?: { id: string; title: string }[];
  /** Услуга работает с лицами реальных людей — нужно подтверждение согласия */
  requiresConsent?: boolean;
}

export const IMAGE_MODEL = 'google/gemini-3.1-flash-lite-image';

/** Общий хвост промпта: держит фотореализм и убирает выдуманный текст на картинке */
export const PHOTO_GUARDRAILS =
  'Photorealistic commercial photography, natural lighting, sharp focus, high detail. ' +
  'Do not add any text, letters, watermarks or logos to the image.';

/** Без текста на картинке: модели пишут буквы с ошибками */
export const NO_TEXT = 'Do not add any text, letters, watermarks or logos to the image.';

/** Отдельно для съёмки товара: сам товар перерисовывать нельзя */
export const PRODUCT_GUARDRAILS =
  'Keep the product itself exactly as in the source photo: identical shape, proportions, colors, ' +
  'materials and any printed labels. Only change the background, scene and lighting. ' +
  PHOTO_GUARDRAILS;

export const SERVICES: ServiceDefinition[] = [
  {
    id: 'content_optimization', title: 'Content optimization',
    description: 'Turn your video idea into a TikTok caption, hook and relevant hashtags.',
    kind: 'text', inputImages: { min: 0, max: 0, label: '' }, maxOutputs: 1,
    presets: [{ id: 'tiktok', title: 'TikTok description', description: 'A hook, caption and hashtags for your next post.', prompt: '' }],
  },
  {
    id: 'marketplace_card',
    title: 'Marketplace listing card',
    description:
      'Product shot on the right background, cropped to the marketplace spec. Headline and badge are rendered by us, not by the model.',
    kind: 'image',
    inputImages: { min: 1, max: 1, label: 'Product photo' },
    maxOutputs: 4,
    imageModel: IMAGE_MODEL,
    marketplaces: [
      {
        id: 'amazon',
        title: 'Amazon',
        width: 2000,
        height: 2000,
        note: 'Square 1:1',
      },
      {
        id: 'ebay',
        title: 'eBay',
        width: 1600,
        height: 1600,
        note: 'Square 1:1',
      },
      {
        id: 'etsy',
        title: 'Etsy',
        width: 2000,
        height: 1500,
        note: 'Landscape 4:3',
      },
      {
        id: 'shopify',
        title: 'Shopify',
        width: 2048,
        height: 2048,
        note: 'Square 1:1',
      },
    ],
    suggestions: [
      'White sneaker on a light grey background, soft shadow',
      'Ceramic mug on a white background, front view',
    ],
    presets: [
      {
        id: 'white',
        title: 'White background',
        description:
          'Main listing photo: product on clean white with a soft shadow',
        prompt:
          'Place the product on a pure white seamless background with a soft natural contact shadow, ' +
          'centered, even studio lighting, e-commerce main listing photo. ' +
          PRODUCT_GUARDRAILS,
      },
      {
        id: 'lifestyle',
        title: 'In context',
        description: 'Product in a real-life scene that shows how it is used',
        prompt:
          'Place the product in a tasteful real-life interior scene relevant to its use, soft daylight, ' +
          'shallow depth of field, lifestyle e-commerce photography. ' +
          PRODUCT_GUARDRAILS,
      },
      {
        id: 'infographic',
        title: 'Infographic ready',
        description: 'Clear space at the top for a headline and badge',
        prompt:
          'Place the product on a clean light gradient background (soft beige to white). Keep the top 35% of the frame ' +
          'completely empty plain background for a headline added later: the whole product, including its cap or top edge, ' +
          'sits in the lower 60% of the frame. ' +
          PRODUCT_GUARDRAILS,
      },
    ],
  },
  {
    id: 'product_shot',
    title: 'Product photography',
    description:
      'Turn one product photo into a set of studio and lifestyle shots.',
    kind: 'image',
    inputImages: { min: 1, max: 1, label: 'Product photo' },
    maxOutputs: 4,
    suggestions: [
      'A clean studio shot with a soft natural shadow',
      'Warm sunlight, natural textures, editorial style',
    ],
    imageModel: IMAGE_MODEL,
    aspectRatios: [
      { id: '1:1', title: 'Square 1:1' },
      { id: '4:5', title: 'Portrait 4:5' },
      { id: '16:9', title: 'Landscape 16:9' },
    ],
    presets: [
      {
        id: 'studio',
        title: 'Studio',
        description: 'Soft light, neutral podium, catalogue look',
        prompt:
          'Studio product shot on a neutral seamless backdrop with a subtle podium, soft diffused key light ' +
          'and gentle reflections. ' +
          PRODUCT_GUARDRAILS,
      },
      {
        id: 'marble',
        title: 'Marble and stone',
        description: 'Premium presentation on a stone surface',
        prompt:
          'Premium product shot on a marble surface with natural window light, soft shadows, minimal props. ' +
          PRODUCT_GUARDRAILS,
      },
      {
        id: 'nature',
        title: 'Natural materials',
        description: 'Wood, linen and dried botanicals — for beauty and food',
        prompt:
          'Product shot on natural materials: warm wood and linen textures, dried botanicals as subtle props, ' +
          'warm morning light. ' +
          PRODUCT_GUARDRAILS,
      },
      {
        id: 'color',
        title: 'Color block',
        description: 'Bold solid background for ad banners',
        prompt:
          'Product shot on a bold solid color background complementing the product, hard directional light, ' +
          'crisp geometric shadow, modern advertising style. ' +
          PRODUCT_GUARDRAILS,
      },
    ],
  },
  {
    id: 'video_ad',
    title: 'Video',
    description:
      'Short product videos from 2 to 60 seconds: product demos, unboxing and lifestyle scenes.',
    kind: 'video',
    inputImages: { min: 0, max: 1, label: 'Product photo (first frame)' },
    maxOutputs: 1,
    aspectRatios: [
      { id: '9:16', title: 'Vertical 9:16' },
      { id: '16:9', title: 'Landscape 16:9' },
    ],
    // Standard и Premium — одна модель Veo 3.1 Fast в разном разрешении: 720p дешевле для покупателя
    videoModels: [
      {
        id: 'standard',
        title: 'Standard',
        description: 'Good for drafts and social posts, 720p',
        model: 'google/veo-3.1-fast',
        resolution: '720p',
        durations: [4, 6, 8],
        usdPerSecond: 0.12,
      },
      {
        id: 'premium',
        title: 'Premium',
        description: 'Detailed video with audio, for final cuts, 1080p',
        model: 'google/veo-3.1-fast',
        resolution: '1080p',
        durations: [4, 6, 8],
        usdPerSecond: 0.12,
      },
    ],
    // Промпт пресета — системная часть под формат: к ней добавляется запрос пользователя
    presets: [
      {
        id: 'custom',
        title: 'Video from scratch',
        description: 'Any scene you describe. Only your prompt is used, with no scene limits.',
        prompt: '',
        suggestions: [
          'A cinematic reveal of a new product in soft morning light',
          'A paper boat drifting down a rainy city street, close-up',
        ],
      },
      {
        id: 'product_demo',
        title: 'Product demo',
        description: 'Your product from the photo turns slowly on a clean background.',
        requiresImage: true,
        prompt:
          'Product demo video. The product from the attached photo stays in the centre of the frame for the whole shot. ' +
          'Slow 360-degree turntable rotation of the product, or a slow smooth camera orbit around it. ' +
          'Clean seamless studio background, soft even light. No people, no hands, no text, captions or logos added. ' +
          'The product never changes its shape, proportions, colours, materials or printed labels.',
        suggestions: [
          'A slow 360° turn of the product on a clean background',
          'A slow camera orbit around the product on a white podium',
        ],
      },
      {
        id: 'unboxing',
        title: 'Unboxing',
        description: 'Hands open the box and lift your product into frame, in close-up.',
        requiresImage: true,
        prompt:
          'Unboxing video in close-up. Hands open a box and lift the product from the attached photo out of it into frame. ' +
          'Top-down or first-person point of view, natural daylight, satisfying tactile detail, stable camera. ' +
          'The product looks exactly as in the photo: same shape, proportions, colours, materials and labels. ' +
          'No text, captions or logos added.',
        suggestions: [
          'Hands open the box and lift the product into frame',
          'Top-down view: tissue paper is pulled back to reveal the product',
        ],
      },
      {
        id: 'lifestyle',
        title: 'Lifestyle scene',
        description: 'Your product in an everyday scene with natural light.',
        prompt:
          'Lifestyle video. The product (from the attached photo, if there is one) is shown in a realistic everyday home scene ' +
          'with natural light. The product stays in focus and fills at least one third of the frame for the whole shot. ' +
          'People may appear but never cover the product. Subtle, smooth camera movement. No text, captions or logos added. ' +
          'If a product photo is attached, keep the product exactly as in the photo.',
        suggestions: [
          'The product on a kitchen table in morning light, a hand reaches for it',
          'The product on a bedside table, soft lamp light in the evening',
        ],
      },
      {
        id: 'atmosphere',
        title: 'Atmospheric b-roll',
        description: 'Landscapes and textures with no people and no product, as background footage.',
        prompt:
          'Atmospheric b-roll footage of a landscape or a texture. No people and no product in the frame. ' +
          'One continuous shot with slow, smooth camera movement and no hard cuts. Calm cinematic mood. ' +
          'No text, captions or logos added.',
        suggestions: [
          'Slow pan across a misty forest at sunrise, no people',
          'Close-up of ocean waves rolling over dark sand, slow motion',
        ],
      },
    ],
  },
  {
    id: 'avatar',
    title: 'Portraits and avatars',
    description:
      'Professional portraits from ordinary selfies. Upload only your own photos, or photos you have consent for.',
    kind: 'image',
    inputImages: {
      min: 1,
      max: 3,
      label: 'Selfies (1–3 photos, different angles work best)',
    },
    maxOutputs: 4,
    imageModel: IMAGE_MODEL,
    requiresConsent: true,
    suggestions: [
      'A confident business headshot on a light grey background',
      'A casual outdoor portrait in warm evening light',
    ],
    presets: [
      {
        id: 'business',
        title: 'Business headshot',
        description: 'For a company page or a CV',
        prompt:
          'Professional corporate headshot of the same person from the reference photos: keep the face, ' +
          'hairstyle and skin tone identical and recognizable. Neutral office background, soft key light, ' +
          'business casual clothing, confident friendly expression. ' +
          PHOTO_GUARDRAILS,
      },
      {
        id: 'linkedin',
        title: 'Social profile',
        description: 'Bright, friendly, close crop',
        prompt:
          'Friendly social media profile portrait of the same person from the reference photos: identical face ' +
          'and features. Bright airy background, natural window light, relaxed smile, close crop. ' +
          PHOTO_GUARDRAILS,
      },
      {
        id: 'creative',
        title: 'Creative',
        description: 'Colored light and an editorial mood',
        prompt:
          'Creative studio portrait of the same person from the reference photos: identical face and features. ' +
          'Colored gel lighting, dark background, editorial fashion look. ' +
          PHOTO_GUARDRAILS,
      },
      {
        id: 'outdoor',
        title: 'Outdoor',
        description: 'City background, natural light',
        prompt:
          'Outdoor portrait of the same person from the reference photos: identical face and features. ' +
          'City street background with soft bokeh, golden hour light, casual clothing. ' +
          PHOTO_GUARDRAILS,
      },
    ],
  },
  {
    id: 'text_to_image',
    title: 'Text to image',
    description: 'Create any image from a text description. A reference photo is optional.',
    kind: 'image',
    inputImages: { min: 0, max: 1, label: 'Reference photo (optional)' },
    maxOutputs: 4,
    imageModel: IMAGE_MODEL,
    aspectRatios: [
      { id: '1:1', title: 'Square 1:1' },
      { id: '4:5', title: 'Portrait 4:5' },
      { id: '16:9', title: 'Landscape 16:9' },
    ],
    suggestions: [
      'An orange floating in space, a chrome ribbon, soft light',
      'An ivory sailboat on a turquoise alpine lake, sculptural pink clouds',
    ],
    presets: [
      {
        id: 'photoreal',
        title: 'Photoreal',
        description: 'Looks like a real photograph',
        prompt:
          'Photorealistic image: natural light, realistic materials and textures, sharp focus, high detail. ' +
          'If a reference photo is attached, use it as a reference. ' + NO_TEXT,
      },
      {
        id: 'concept_art',
        title: 'Concept art',
        description: 'Painterly digital art for ideas and worlds',
        prompt:
          'Concept art illustration: painterly digital art, strong composition, dramatic lighting, rich atmosphere. ' +
          'If a reference photo is attached, use it as a reference. ' + NO_TEXT,
      },
      {
        id: 'brand_visuals',
        title: 'Brand visuals',
        description: 'Clean marketing imagery with space to breathe',
        prompt:
          'Clean brand visual for marketing: simple composition, generous negative space, a cohesive limited colour palette, ' +
          'polished commercial look. If a reference photo is attached, use it as a reference. ' + NO_TEXT,
      },
      {
        id: 'moodboard',
        title: 'Moodboard',
        description: 'A collage of images in one visual direction',
        prompt:
          'Moodboard collage: a neat grid of 6 to 9 related images exploring one visual direction (colours, textures, ' +
          'materials, lighting and props) on a neutral background, editorial look. ' +
          'If a reference photo is attached, use it as a reference. ' + NO_TEXT,
      },
    ],
  },
  {
    id: 'social_cover',
    title: 'Social covers',
    description: 'Vertical 9:16 covers for Reels, Shorts and TikTok, from a description or a photo.',
    kind: 'image',
    inputImages: { min: 0, max: 1, label: 'Photo (optional)' },
    maxOutputs: 4,
    imageModel: IMAGE_MODEL,
    aspectRatios: [{ id: '9:16', title: 'Vertical 9:16' }],
    suggestions: [
      'A cup of coffee on a sunny windowsill, cosy morning mood',
      'Running shoes on a wet city street at night, neon reflections',
    ],
    presets: [
      {
        id: 'bold',
        title: 'Bold subject',
        description: 'One clear subject, strong contrast, room for a title',
        prompt:
          'Vertical 9:16 cover image for a short video: one bold central subject, strong contrast, clean uncluttered ' +
          'background, empty space in the upper third for a title added later. ' + PHOTO_GUARDRAILS,
      },
      {
        id: 'lifestyle',
        title: 'Lifestyle moment',
        description: 'A natural, candid scene',
        prompt:
          'Vertical 9:16 cover image for a short video: a natural candid lifestyle moment, warm light, authentic feel, ' +
          'subject in the lower two thirds of the frame. ' + PHOTO_GUARDRAILS,
      },
      {
        id: 'flatlay',
        title: 'Flat lay',
        description: 'Objects arranged and shot from above',
        prompt:
          'Vertical 9:16 cover image for a short video: a tidy flat lay of objects shot from directly above on a textured ' +
          'surface, soft daylight, balanced composition. ' + PHOTO_GUARDRAILS,
      },
    ],
  },
  {
    id: 'ad_creative',
    title: 'Ad creatives',
    description: 'One brief gives 2 to 4 different variations for an A/B test.',
    kind: 'image',
    inputImages: { min: 0, max: 1, label: 'Product photo (optional)' },
    minOutputs: 2,
    maxOutputs: 4,
    distinctVariants: true,
    imageModel: IMAGE_MODEL,
    aspectRatios: [
      { id: '1:1', title: 'Square 1:1' },
      { id: '4:5', title: 'Portrait 4:5' },
      { id: '9:16', title: 'Vertical 9:16' },
      { id: '16:9', title: 'Landscape 16:9' },
    ],
    suggestions: [
      'A white sneaker floating in space, orange backdrop, soft shadows',
      'A glass bottle of lemonade on ice, bright summer colours',
    ],
    presets: [
      {
        id: 'product_hero',
        title: 'Product hero',
        description: 'The product as the clear hero of the ad',
        prompt:
          'Advertising image with the product as the clear hero, premium lighting, clean background, space for a headline. ' +
          'If a product photo is attached, keep the product exactly as in the photo. ' + PHOTO_GUARDRAILS,
      },
      {
        id: 'lifestyle',
        title: 'Lifestyle',
        description: 'The product in use, in a real setting',
        prompt:
          'Advertising image showing the product in use in a real-life setting, natural light, aspirational mood. ' +
          'If a product photo is attached, keep the product exactly as in the photo. ' + PHOTO_GUARDRAILS,
      },
      {
        id: 'color_block',
        title: 'Color block',
        description: 'Bold solid background, graphic look',
        prompt:
          'Advertising image on a bold solid colour background that complements the product, hard directional light, ' +
          'crisp shadow, modern graphic look. If a product photo is attached, keep the product exactly as in the photo. ' +
          PHOTO_GUARDRAILS,
      },
    ],
  },
  {
    id: 'presentation_visual',
    title: 'Presentation visuals',
    description: 'Wide 16:9 visuals for slides, pitches and client decks.',
    kind: 'image',
    inputImages: { min: 0, max: 1, label: 'Reference (optional)' },
    maxOutputs: 4,
    imageModel: IMAGE_MODEL,
    aspectRatios: [{ id: '16:9', title: 'Landscape 16:9' }],
    suggestions: [
      'A calm abstract landscape in blue and sand tones for a title slide',
      'A modern office team working around a large table, soft daylight',
    ],
    presets: [
      {
        id: 'title_slide',
        title: 'Title slide',
        description: 'A background with clear space for a headline',
        prompt:
          'Wide 16:9 presentation background: calm, uncluttered image with the main visual weight on the right and clear empty ' +
          'space on the left half for a headline added later. ' + NO_TEXT,
      },
      {
        id: 'concept',
        title: 'Concept illustration',
        description: 'Explains an idea at a glance',
        prompt:
          'Wide 16:9 conceptual illustration that explains one idea at a glance: simple metaphor, clean modern style, ' +
          'limited colour palette. ' + NO_TEXT,
      },
      {
        id: 'scene',
        title: 'Photo scene',
        description: 'A realistic photo for a section divider',
        prompt: 'Wide 16:9 realistic photograph for a presentation slide, balanced composition. ' + PHOTO_GUARDRAILS,
      },
    ],
  },
];

export function getService(id: string): ServiceDefinition | undefined {
  return SERVICES.find((service) => service.id === id);
}

export function getPreset(
  service: ServiceDefinition,
  id: string,
): Preset | undefined {
  return service.presets.find((preset) => preset.id === id);
}
