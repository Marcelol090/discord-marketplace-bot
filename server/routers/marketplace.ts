import { router, publicProcedure, protectedProcedure } from "../_core/trpc";
import { z } from "zod";
import { container } from "../infrastructure/di/container";
import { ProductService } from "../domain/services/ProductService";
import { CategoryService } from "../domain/services/CategoryService";
import { CartService } from "../domain/services/CartService";
import { OrderService } from "../domain/services/OrderService";
import { PaymentService } from "../domain/services/PaymentService";
import { ChannelPostingService } from "../infrastructure/discord/ChannelPostingService";

// Resolve lazily on first use: resolving at import time crashes before
// setupDependencyInjection() runs (and PaymentService requires Stripe env).
let _productService: ProductService | undefined;
const getProductService = () => (_productService ??= container.resolve(ProductService));
let _categoryService: CategoryService | undefined;
const getCategoryService = () => (_categoryService ??= container.resolve(CategoryService));
let _cartService: CartService | undefined;
const getCartService = () => (_cartService ??= container.resolve(CartService));
let _orderService: OrderService | undefined;
const getOrderService = () => (_orderService ??= container.resolve(OrderService));
let _paymentService: PaymentService | undefined;
const getPaymentService = () => (_paymentService ??= container.resolve(PaymentService));
const channelPostingService = new ChannelPostingService();

export const marketplaceRouter = router({
  // Products
  products: router({
    list: publicProcedure.query(async () => {
      return await getProductService().getActiveProducts();
    }),

    listAll: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user?.role !== "admin") {
        throw new Error("Unauthorized");
      }
      return await getProductService().getAllProducts();
    }),

    getById: publicProcedure.input(z.number()).query(async ({ input }) => {
      return await getProductService().getProductById(input);
    }),

    getByCategory: publicProcedure.input(z.number()).query(async ({ input }) => {
      return await getProductService().getProductsByCategory(input);
    }),

    create: protectedProcedure
      .input(
        z.object({
          categoryId: z.number(),
          name: z.string(),
          description: z.string().optional(),
          price: z.string(),
          stock: z.number().optional(),
          imageUrl: z.string().optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }
        return await getProductService().createProduct(input);
      }),

    update: protectedProcedure
      .input(
        z.object({
          id: z.number(),
          categoryId: z.number().optional(),
          name: z.string().optional(),
          description: z.string().optional(),
          price: z.string().optional(),
          stock: z.number().optional(),
          imageUrl: z.string().optional(),
          isActive: z.boolean().optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }
        const { id, ...data } = input;
        return await getProductService().updateProduct(id, data);
      }),

    delete: protectedProcedure
      .input(z.number())
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }
        await getProductService().deleteProduct(input);
        return { success: true };
      }),
  }),

  // Categories
  categories: router({
    list: publicProcedure.query(async () => {
      return await getCategoryService().getAllCategories();
    }),

    getById: publicProcedure.input(z.number()).query(async ({ input }) => {
      return await getCategoryService().getCategoryById(input);
    }),

    create: protectedProcedure
      .input(
        z.object({
          name: z.string(),
          description: z.string().optional(),
          emoji: z.string().optional(),
          order: z.number().optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }
        return await getCategoryService().createCategory(input);
      }),

    update: protectedProcedure
      .input(
        z.object({
          id: z.number(),
          name: z.string().optional(),
          description: z.string().optional(),
          emoji: z.string().optional(),
          order: z.number().optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }
        const { id, ...data } = input;
        return await getCategoryService().updateCategory(id, data);
      }),

    delete: protectedProcedure
      .input(z.number())
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }
        await getCategoryService().deleteCategory(input);
        return { success: true };
      }),
  }),

  // Cart
  cart: router({
    get: protectedProcedure.query(async ({ ctx }) => {
      const cart = await getCartService().getCart(ctx.user!.id);
      return {
        items: cart.getItems(),
        total: await getCartService().getCartTotal(ctx.user!.id),
      };
    }),

    addItem: protectedProcedure
      .input(
        z.object({
          productId: z.number(),
          quantity: z.number().default(1),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await getCartService().addToCart(ctx.user!.id, input.productId, input.quantity);
        return { success: true };
      }),

    removeItem: protectedProcedure
      .input(z.number())
      .mutation(async ({ input, ctx }) => {
        await getCartService().removeFromCart(ctx.user!.id, input);
        return { success: true };
      }),

    updateQuantity: protectedProcedure
      .input(
        z.object({
          productId: z.number(),
          quantity: z.number(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await getCartService().updateCartItemQuantity(
          ctx.user!.id,
          input.productId,
          input.quantity
        );
        return { success: true };
      }),

    clear: protectedProcedure.mutation(async ({ ctx }) => {
      await getCartService().clearCart(ctx.user!.id);
      return { success: true };
    }),
  }),

  // Orders
  orders: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      return await getOrderService().getOrdersByUserId(ctx.user!.id);
    }),

    getById: protectedProcedure
      .input(z.number())
      .query(async ({ input, ctx }) => {
        const order = await getOrderService().getOrderById(input);
        if (order?.userId !== ctx.user!.id && ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }
        return order;
      }),

    create: protectedProcedure
      .input(
        z.object({
          totalAmount: z.string(),
          paymentMethod: z.enum(["pix", "credit_card"]),
          shippingAddress: z.object({
            street: z.string(),
            number: z.string(),
            complement: z.string().optional(),
            city: z.string(),
            state: z.string(),
            zipCode: z.string(),
            country: z.string().default("BR"),
          }),
          notes: z.string().optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const order = await getOrderService().createOrder({
          userId: ctx.user!.id,
          discordUserId: ctx.user!.openId,
          totalAmount: input.totalAmount,
          paymentMethod: input.paymentMethod,
          shippingAddress: input.shippingAddress,
          notes: input.notes,
        });

        // Clear cart after order creation
        await getCartService().clearCart(ctx.user!.id);

        return order;
      }),

    updateStatus: protectedProcedure
      .input(
        z.object({
          orderId: z.number(),
          status: z.enum(["pending", "paid", "processing", "shipped", "delivered", "cancelled"]),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }

        switch (input.status) {
          case "paid":
            return await getOrderService().markOrderAsPaid(input.orderId, "");
          case "processing":
            return await getOrderService().markOrderAsProcessing(input.orderId);
          case "shipped":
            return await getOrderService().markOrderAsShipped(input.orderId, "");
          case "delivered":
            return await getOrderService().markOrderAsDelivered(input.orderId);
          case "cancelled":
            return await getOrderService().cancelOrder(input.orderId);
          default:
            throw new Error("Invalid status");
        }
      }),
  }),

  // Payments
  payments: router({
    generatePixQrCode: protectedProcedure
      .input(
        z.object({
          amount: z.string(),
          description: z.string(),
          orderId: z.number(),
        })
      )
      .mutation(async ({ input }) => {
        return await getPaymentService().generatePixQrCode(input);
      }),

    processCardPayment: protectedProcedure
      .input(
        z.object({
          amount: z.string(),
          description: z.string(),
          orderId: z.number(),
          token: z.string(),
        })
      )
      .mutation(async ({ input }) => {
        return await getPaymentService().processCardPayment(input);
      }),

    verifyPaymentStatus: protectedProcedure
      .input(z.string())
      .query(async ({ input }) => {
        const isVerified = await getPaymentService().verifyPaymentStatus(input);
        return { verified: isVerified };
      }),
  }),

  channels: router({
    postProductShowcase: protectedProcedure
      .input(
        z.object({
          guildId: z.string(),
          showcaseChannelId: z.string(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }

        const products = await getProductService().getActiveProducts();
        await channelPostingService.postProductShowcase({
          guildId: input.guildId,
          showcaseChannelId: input.showcaseChannelId,
          products: products.map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description || undefined,
            price: parseFloat(p.price),
            imageUrl: p.imageUrl || undefined,
            stock: p.stock,
            categoryId: p.categoryId,
          } as any)),
        });

        return { success: true };
      }),

    postAnnouncement: protectedProcedure
      .input(
        z.object({
          guildId: z.string(),
          announcementChannelId: z.string(),
          title: z.string(),
          description: z.string(),
          imageUrl: z.string().optional(),
          color: z.number().optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }

        await channelPostingService.postAnnouncement({
          guildId: input.guildId,
          announcementChannelId: input.announcementChannelId,
          title: input.title,
          description: input.description,
          imageUrl: input.imageUrl,
          color: input.color,
        });

        return { success: true };
      }),

    postPromotion: protectedProcedure
      .input(
        z.object({
          guildId: z.string(),
          promotionChannelId: z.string(),
          title: z.string(),
          discount: z.number(),
          productIds: z.array(z.number()),
          endDate: z.string(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }

        const products = await Promise.all(
          input.productIds.map((id) => getProductService().getProductById(id))
        );

        const promotionProducts = products
          .filter((p) => p !== null)
          .map((p) => ({
            id: p!.id,
            name: p!.name,
            originalPrice: parseFloat(p!.price),
            discountedPrice: parseFloat(p!.price) * (1 - input.discount / 100),
          } as any));

        await channelPostingService.postPromotion({
          guildId: input.guildId,
          promotionChannelId: input.promotionChannelId,
          title: input.title,
          discount: input.discount,
          products: promotionProducts,
          endDate: input.endDate,
        });

        return { success: true };
      }),

    postNewProduct: protectedProcedure
      .input(
        z.object({
          guildId: z.string(),
          announcementChannelId: z.string(),
          productId: z.number(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (ctx.user?.role !== "admin") {
          throw new Error("Unauthorized");
        }

        const product = await getProductService().getProductById(input.productId);
        if (!product) {
          throw new Error("Product not found");
        }

        await channelPostingService.postNewProduct({
          guildId: input.guildId,
          announcementChannelId: input.announcementChannelId,
          product: {
            id: product.id,
            name: product.name,
            description: product.description || undefined,
            price: parseFloat(product.price),
            imageUrl: product.imageUrl || undefined,
          },
        });

        return { success: true };
      }),
  }),
});
