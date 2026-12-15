import React from 'react';

const offerPercentages = [10, 15, 20, 25, 30, 35, 40];
const getRandomOffer = () => offerPercentages[Math.floor(Math.random() * offerPercentages.length)];

const generateProduct = (baseProduct, index) => {
  // Show offers by having higher original prices
  const offer = (index < 20) ? getRandomOffer() : null;

  // Custom variant generation with higher original prices and final selling prices
  let variants = [];

  // Vanilla and Strawberry final pricing with higher original prices
  if (baseProduct.id === 1 || baseProduct.id === 3) {
    variants = [
      { id: `${baseProduct.id}-50ml`, size: '50ml', originalPrice: 12, price: 8 },
      { id: `${baseProduct.id}-100ml`, size: '100ml', originalPrice: 22, price: 15 },
      { id: `${baseProduct.id}-bulk`, size: 'Bulk (500ml)', originalPrice: 550, price: 300 },
    ];
  }
  // Chocolate Icecream final pricing with higher original prices
  else if (baseProduct.id === 2) {
    variants = [
      { id: `${baseProduct.id}-50ml`, size: '50ml', originalPrice: 15, price: 10 },
      { id: `${baseProduct.id}-100ml`, size: '100ml', originalPrice: 30, price: 20 },
      { id: `${baseProduct.id}-bulk`, size: 'Bulk (500ml)', originalPrice: 800, price: 400 },
    ];
  }
  // Mango, Black Current final pricing with higher original prices
  else if (baseProduct.id === 10 || baseProduct.id === 5) {
    variants = [
      { id: `${baseProduct.id}-50ml`, size: '50ml', originalPrice: 15, price: 10 },
      { id: `${baseProduct.id}-100ml`, size: '100ml', originalPrice: 30, price: 20 },
      { id: `${baseProduct.id}-bulk`, size: 'Bulk (500ml)', originalPrice: 800, price: 400 },
    ];
  }
  // Lichi, Blueberry final pricing with higher original prices (Bulk only)
  else if (baseProduct.id === 4 || baseProduct.id === 8) {
    variants = [
      { id: `${baseProduct.id}-bulk`, size: 'Bulk (500ml)', originalPrice: 850, price: 400 },
    ];
  }
  // Butterscotch, Pista final pricing with higher original prices
  else if (baseProduct.id === 6 || baseProduct.id === 7) {
    variants = [
      { id: `${baseProduct.id}-50ml`, size: '50ml', originalPrice: 15, price: 10 },
      { id: `${baseProduct.id}-100ml`, size: '100ml', originalPrice: 28, price: 20 },
      { id: `${baseProduct.id}-bulk`, size: 'Bulk (500ml)', originalPrice: 700, price: 400 },
    ];
  }
  // Tutty Fruity final pricing with higher original price (Bulk only)
  else if (baseProduct.id === 11) {
    variants = [
      { id: `${baseProduct.id}-bulk`, size: 'Bulk (500ml)', originalPrice: 700, price: 400 },
    ];
  }
  // Sapota, Jackfruit, Coconut final pricing with higher original prices (Bulk only)
  else if (baseProduct.id === 17 || baseProduct.id === 13 || baseProduct.id === 15) {
    variants = [
      { id: `${baseProduct.id}-bulk`, size: 'Bulk (500ml)', originalPrice: 1000, price: 800 },
    ];
  }
  // Natural Orange, Natural Mango final pricing with higher original prices (1 piece)
  else if (baseProduct.id === 12 || baseProduct.id === 16) {
    variants = [
      { id: `${baseProduct.id}-piece`, size: '1 piece', originalPrice: 80, price: 60 },
    ];
  }
  // Cassatta Ball final pricing with higher original price (1 piece)
  else if (baseProduct.id === 19) {
    variants = [
      { id: `${baseProduct.id}-piece`, size: '1 piece', originalPrice: 500, price: 400 },
    ];
  }
  // Abucatta Roll final pricing with higher original prices
  else if (baseProduct.id === 18) {
    variants = [
      { id: `${baseProduct.id}-normal`, size: 'Normal', originalPrice: 280, price: 150 },
      { id: `${baseProduct.id}-special`, size: 'Special', originalPrice: 350, price: 200 },
    ];
  }
  // Pot Kulfi final pricing with higher original price (1 piece)
  else if (baseProduct.id === 9) {
    variants = [
      { id: `${baseProduct.id}-piece`, size: '1 piece', originalPrice: 70, price: 50 },
    ];
  }
  // Dry Ice pricing (minimum 5kg)
  else if (baseProduct.id === 20) {
    variants = [
      { id: `${baseProduct.id}-5kg`, size: '5 kg (Minimum)', originalPrice: 500, price: 400, minQuantity: 1 },
      { id: `${baseProduct.id}-10kg`, size: '10 kg', originalPrice: 1000, price: 800 },
      { id: `${baseProduct.id}-custom`, size: 'Custom (per kg)', originalPrice: 100, price: 80, minQuantity: 5 },
    ];
  }
  // Default fallback for any other products
  else {
    variants = [
      { id: `${baseProduct.id}-50ml`, size: '50ml', originalPrice: baseProduct.basePrice * 0.7, price: baseProduct.basePrice * 0.5 },
      { id: `${baseProduct.id}-100ml`, size: '100ml', originalPrice: baseProduct.basePrice * 1.4, price: baseProduct.basePrice },
      { id: `${baseProduct.id}-bulk`, size: 'Bulk (500ml)', originalPrice: baseProduct.basePrice * 5.5, price: baseProduct.basePrice * 4 },
    ];
  }

  return {
    ...baseProduct,
    name: baseProduct.name.replace('Ice Cream', 'Icecream'),
    description: baseProduct.description.replace('ice cream', 'icecream'),
    offer: Math.round(((variants[0].originalPrice - variants[0].price) / variants[0].originalPrice) * 100), // Calculate actual discount percentage
    variants,
    // Deprecated fields, variants should be used
    price: variants[0].price, // Use first variant as default price
    originalPrice: variants[0].originalPrice, // Show original price for discount display
    image: baseProduct.image, // add image property here
  };
};

const baseProducts = [
  // Classic Flavors (including seasonal mapped to classic)
  { id: 1, name: 'Vanilla Icecream', basePrice: 19, category: 'classic', description: 'Rich and creamy vanilla icecream made with Madagascar vanilla beans', rating: 4.9, popular: true, image: './images/vanilla.jpg' },
  { id: 2, name: 'Chocolate Icecream', basePrice: 150, category: 'classic', description: 'Indulgent chocolate icecream with ribbons of rich fudge', rating: 4.8, popular: true, image: './images/1.jpg' },
  { id: 3, name: 'Strawberry Icecream', basePrice: 140, category: 'classic', description: 'Made with fresh strawberries and real fruit chunks', rating: 4.7, popular: false, image: './images/Strawberry.jpg' },
  { id: 4, name: 'Lichi Icecream', basePrice: 160, category: 'classic', description: 'Cool mint icecream loaded with dark chocolate chips', rating: 4.6, popular: false, image: './images/lichi.jpg' },
  { id: 5, name: 'Black Current Icecream', basePrice: 170, category: 'classic', description: 'Creamy vanilla base with chunks of chocolate sandwich cookies', rating: 4.8, popular: true, image: './images/blackcurren.jpg' },
  { id: 6, name: 'Butter Scotch Icecream', basePrice: 130, category: 'classic', description: 'Classic butterscotch icecream with caramel swirls', rating: 4.5, popular: false, image: './images/butterstoch.jpg' },
  { id: 7, name: 'Pista Icecream', basePrice: 145, category: 'classic', description: 'Perfect combination of vanilla, chocolate, and strawberry', rating: 4.4, popular: false, image: './images/pista.jpg' },
  { id: 8, name: 'Blueberry Icecream', basePrice: 180, category: 'classic', description: 'Chocolate icecream with mini marshmallows and almonds', rating: 4.7, popular: false, image: './images/blueberry.jpg' },

  // Premium Collection (including sugar-free mapped to premium)
  { id: 9, name: 'Pot Kulfi', basePrice: 220, category: 'premium', description: 'Authentic kulfi flavor with real pistachios and cardamom', rating: 4.8, popular: true, image: './images/pistachio_kulfi.jpg' },
  // Seasonal Specials mapped to classic
  { id: 10, name: 'Mango Icecream', basePrice: 180, category: 'classic', description: 'Made with Alphonso mangoes, available during mango season', rating: 4.9, popular: true, image: './images/Mango.jpg' },
  { id: 11, name: 'Tutty Fruity', basePrice: 160, category: 'classic', description: 'Coconut Paradise Icecream', rating: 4.7, popular: false, image: './images/tutifruity.jpg' },
  { id: 12, name: 'Natural Orange Icecream', basePrice: 190, category: 'special', description: 'Seasonal favorite with warm spices and pumpkin', rating: 4.5, popular: false, image: './images/orange.jpg' },
  { id: 13, name: 'Natural Jackfruit Icecream', basePrice: 200, category: 'special', description: 'Festive eggnog icecream available during holidays', rating: 4.6, popular: false, image: './images/natural_jackfruit.jpg' },

  // Sugar-Free mapped to premium
  { id: 15, name: 'Tender Coconut', basePrice: 150, category: 'special', description: 'All the taste of vanilla without the sugar', rating: 4.3, popular: false, image: './images/elaneer.jpg' },
  { id: 16, name: 'Natural Mango', basePrice: 170, category: 'special', description: 'Rich chocolate flavor without added sugar', rating: 4.4, popular: false, image: './images/mango natural.jpg' },
  { id: 17, name: 'Natural Sapota', basePrice: 160, category: 'special', description: 'Natural strawberry sweetness without sugar', rating: 4.2, popular: false, image: './images/sapota.jpg' },
  { id: 18, name: 'Abucatta Roll', basePrice: 165, category: 'premium', description: 'Refreshing mint flavor, sugar-free', rating: 4.1, popular: false, image: './images/abucatta.jpg' },
  { id: 19, name: 'Cassatta Ball', basePrice: 175, category: 'premium', description: 'Rich coffee flavor without the sugar', rating: 4.3, popular: false, image: './images/casatta.jpg' },

  // Dry Ice
  { id: 20, name: 'Dry Ice', basePrice: 80, category: 'special', description: 'Premium quality dry ice (solid CO₂) perfect for cooling, special effects, and preservation. Minimum order 5kg. ₹80 per kg.', rating: 4.5, popular: false, image: './images/dry_ice.png' },
];

export const products = baseProducts.map(generateProduct);

export const categories = [
  { id: 'all', name: 'All Products', count: 19 },
  { id: 'classic', name: 'Classic Flavors', count: 10 },
  { id: 'premium', name: 'Premium Collections', count: 3 },
  { id: 'special', name: 'Special Varietys', count: 6 },
];
