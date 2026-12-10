import { PRODUCTS } from "./catalog.js";

const artwork = {
  "print-collection-01": {
    collection: "photography",
    category: "Portrait Photography",
    image: "/images/portfolio/1.12.jpeg",
    imageAlt: "Portrait of a woman in a gold dress seated in a car",
    description: "A portrait framed by the window of a car, with a gold dress catching the light.",
    story: "This photograph brings together an expressive portrait, rich detail and a quiet moment."
  },
  "print-collection-02": {
    collection: "photography",
    category: "Portrait Photography",
    image: "/images/portfolio/1.18.jpeg",
    imageAlt: "Portrait of a person sitting on a bicycle outdoors",
    description: "An outdoor portrait of a person seated on a bicycle.",
    story: "This photograph captures a relaxed moment surrounded by greenery."
  },
  "print-collection-03": {
    collection: "photography",
    category: "Portrait Photography",
    image: "/images/portfolio/1.7.jpeg",
    imageAlt: "A musician with a guitar photographed in motion",
    description: "A musician with a guitar photographed against a vivid red backdrop.",
    story: "Movement and colour bring an energetic feel to this portrait."
  },
  "print-collection-04": {
    collection: "double-exposure",
    category: "Double Exposure",
    image: "/images/portfolio/2.16.jpeg",
    imageAlt: "Layered portraits of a person outdoors among trees",
    description: "A layered portrait set in a green outdoor space.",
    story: "Overlapping perspectives bring movement and detail together in this double exposure."
  }
};

export const shopProducts = Object.entries(artwork).map(([slug, details]) => ({
  slug,
  name: PRODUCTS[slug].name,
  price: PRODUCTS[slug].basePrice,
  ...details
}));
