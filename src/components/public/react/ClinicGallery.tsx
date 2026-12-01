import { useI18n, type TranslationKey } from '../../../lib/i18n';

interface GalleryImage {
  src: string;
  alt: TranslationKey;
  width: number;
  height: number;
}

const IMAGES: GalleryImage[] = [
  { src: '/images/clinic-reception.jpg', alt: 'gallery.altReception', width: 1392, height: 752 },
  { src: '/images/clinic-room.jpg', alt: 'gallery.altRoom', width: 1184, height: 880 },
  { src: '/images/hero-aesthetic.jpg', alt: 'gallery.altCare', width: 1184, height: 880 },
  { src: '/images/clinic-detail.jpg', alt: 'gallery.altDetail', width: 1184, height: 880 },
];

export default function ClinicGallery() {
  const { t } = useI18n();

  return (
    <section className="mx-auto w-full max-w-[1200px] px-5 pb-2 pt-8 sm:px-8">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {IMAGES.map((image, index) => (
          <figure
            key={image.src}
            style={{ animationDelay: `${index * 60}ms` }}
            className="anim-fade-up hover-lift overflow-hidden rounded-md border border-border bg-surface-alt"
          >
            <img
              src={image.src}
              alt={t(image.alt)}
              width={image.width}
              height={image.height}
              loading="lazy"
              className="h-[170px] w-full object-cover sm:h-[210px]"
            />
          </figure>
        ))}
      </div>
    </section>
  );
}
