import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";

import { CurrentUser, Roles } from "../../common/auth/auth.decorators";
import type { AuthenticatedUser } from "../../common/auth/authenticated-user";
import { CATALOGUE_ROLES } from "../../common/auth/roles.constants";
import { InventoryService, type InventoryView } from "../inventory/inventory.service";
import { AdjustInventoryDto } from "../inventory/dto/inventory.dto";
import { AdminProductsService, type AdminProductPage } from "./admin-products.service";
import { ListAdminProductsQueryDto } from "./dto/catalogue-query.dto";
import {
  AddProductImageDto,
  CreateProductDto,
  CreateProductVariantDto,
  SetProductVideoDto,
  UpdateProductDto,
  UpdateProductImageDto,
  UpdateProductVariantDto,
} from "./dto/product.dto";
import type { AdminProductView } from "./product.views";

@ApiTags("Admin: Products")
@ApiBearerAuth()
@Roles(...CATALOGUE_ROLES)
@Controller("admin/products")
export class AdminProductsController {
  constructor(
    private readonly products: AdminProductsService,
    private readonly inventory: InventoryService,
  ) {}

  @Get()
  @ApiOperation({ summary: "List products, including drafts and archived items" })
  list(@Query() query: ListAdminProductsQueryDto): Promise<AdminProductPage> {
    return this.products.list(query);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get one product with full stock figures" })
  get(@Param("id", ParseUUIDPipe) id: string): Promise<AdminProductView> {
    return this.products.get(id);
  }

  @Post()
  @ApiOperation({ summary: "Create a product (with its inventory record)" })
  create(
    @Body() dto: CreateProductDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AdminProductView> {
    return this.products.create(dto, actor.id);
  }

  @Patch(":id")
  @ApiOperation({ summary: "Update product details and category assignments" })
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AdminProductView> {
    return this.products.update(id, dto, actor.id);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Archive and soft-delete a product" })
  remove(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    return this.products.remove(id, actor.id);
  }

  @Post(":id/images")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Attach an uploaded image to a product" })
  addImage(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AddProductImageDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AdminProductView> {
    return this.products.addImage(id, dto, actor.id);
  }

  @Patch(":id/images/:imageId")
  @ApiOperation({ summary: "Update image metadata, order or primary flag" })
  updateImage(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("imageId", ParseUUIDPipe) imageId: string,
    @Body() dto: UpdateProductImageDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AdminProductView> {
    return this.products.updateImage(id, imageId, dto, actor.id);
  }

  @Delete(":id/images/:imageId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Detach an image from a product" })
  removeImage(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("imageId", ParseUUIDPipe) imageId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    return this.products.removeImage(id, imageId, actor.id);
  }

  @Put(":id/video")
  @ApiOperation({
    summary: "Attach a product video uploaded to Cloudinary (replaces any existing video)",
  })
  setVideo(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SetProductVideoDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AdminProductView> {
    return this.products.setVideo(id, dto, actor.id);
  }

  @Delete(":id/video")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove the product video" })
  async removeVideo(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.products.removeVideo(id, actor.id);
  }

  @Post(":id/variants")
  @ApiOperation({ summary: "Add a colour (variant) to a product" })
  createVariant(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CreateProductVariantDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AdminProductView> {
    return this.products.createVariant(id, dto, actor.id);
  }

  @Patch(":id/variants/:variantId")
  @ApiOperation({ summary: "Rename, reprice, re-swatch, deactivate or make default a colour" })
  updateVariant(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Body() dto: UpdateProductVariantDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AdminProductView> {
    return this.products.updateVariant(id, variantId, dto, actor.id);
  }

  @Delete(":id/variants/:variantId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove a colour. Order history keeps it." })
  async removeVariant(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.products.removeVariant(id, variantId, actor.id);
  }

  @Post(":id/variants/:variantId/images")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Add a photo to one colour (shown when the colour uses its own media)" })
  addVariantImage(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Body() dto: AddProductImageDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AdminProductView> {
    return this.products.addVariantImage(id, variantId, dto, actor.id);
  }

  @Delete(":id/variants/:variantId/images/:imageId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove a photo from one colour" })
  removeVariantImage(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Param("imageId", ParseUUIDPipe) imageId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    return this.products.removeVariantImage(id, variantId, imageId, actor.id);
  }

  @Put(":id/variants/:variantId/video")
  @ApiOperation({ summary: "Set the video of one colour (replaces any existing one)" })
  setVariantVideo(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Body() dto: SetProductVideoDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AdminProductView> {
    return this.products.setVariantVideo(id, variantId, dto, actor.id);
  }

  @Delete(":id/variants/:variantId/video")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove the video of one colour" })
  async removeVariantVideo(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.products.removeVariantVideo(id, variantId, actor.id);
  }

  @Get(":id/variants/:variantId/inventory")
  @ApiOperation({ summary: "Get stock levels for one colour" })
  getVariantInventory(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
  ): Promise<InventoryView> {
    return this.inventory.getForVariant(id, variantId);
  }

  @Patch(":id/variants/:variantId/inventory")
  @ApiOperation({ summary: "Set or adjust stock for one colour. Every change is audited." })
  async adjustVariantInventory(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Body() dto: AdjustInventoryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<InventoryView> {
    return this.inventory.adjust(id, variantId, dto, actor.id);
  }

  @Get(":id/inventory")
  @ApiOperation({ summary: "Get stock levels for the default colour (single-variant products)" })
  async getInventory(@Param("id", ParseUUIDPipe) id: string): Promise<InventoryView> {
    return this.inventory.getForVariant(id, await this.inventory.defaultVariantId(id));
  }

  @Patch(":id/inventory")
  @ApiOperation({
    summary:
      "Set or adjust stock for the default colour (single-variant products). Every change is audited.",
  })
  async adjustInventory(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AdjustInventoryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<InventoryView> {
    return this.inventory.adjust(id, await this.inventory.defaultVariantId(id), dto, actor.id);
  }
}
