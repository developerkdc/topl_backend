import mongoose, { isValidObjectId } from 'mongoose';
import ApiResponse from '../../../../utils/ApiResponse.js';
import { StatusCodes } from '../../../../utils/constants.js';
import { dynamic_filter } from '../../../../utils/dymanicFilter.js';
import { DynamicSearch } from '../../../../utils/dynamicSearch/dynamic.js';
import catchAsync from '../../../../utils/errors/catchAsync.js';
import ApiError from '../../../../utils/errors/apiError.js';
import color_damage_model from '../../../../database/schema/factory/colour/colour_damage/colour_damage.schema.js';
import { color_done_details_model } from '../../../../database/schema/factory/colour/colour_done/colour_done.schema.js';
import { createFactoryColorDamageExcel } from '../../../../config/downloadExcel/Logs/Factory/Color/ColorDamage/index.js';
import { runConditionalHydratedPagination } from '../../../../utils/pagination/runConditionalHydratedPagination.js';

export const listing_color_damage = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, sortBy = 'updatedAt', sort = 'desc' } =
    req.query;

  const aggLookupColorDoneDetails = {
    $lookup: {
      from: 'color_done_details',
      localField: 'color_done_id',
      foreignField: '_id',
      as: 'color_done_details',
    },
  };
  const aggLookUpIssueForColorDetails = {
    $lookup: {
      from: 'issue_for_colour_details_view',
      localField: 'color_done_details.issue_for_color_id',
      foreignField: '_id',
      as: 'issue_for_color_details',
    },
  };

  const aggCreatedByLookup = {
    $lookup: {
      from: 'users',
      localField: 'created_by',
      foreignField: '_id',
      pipeline: [
        {
          $project: {
            user_name: 1,
            user_type: 1,
            dept_name: 1,
            first_name: 1,
            last_name: 1,
            email_id: 1,
            mobile_no: 1,
          },
        },
      ],
      as: 'created_by',
    },
  };
  const aggUpdatedByLookup = {
    $lookup: {
      from: 'users',
      localField: 'updated_by',
      foreignField: '_id',
      pipeline: [
        {
          $project: {
            user_name: 1,
            user_type: 1,
            dept_name: 1,
            first_name: 1,
            last_name: 1,
            email_id: 1,
            mobile_no: 1,
          },
        },
      ],
      as: 'updated_by',
    },
  };
  const aggCreatedByUnwind = {
    $unwind: {
      path: '$created_by',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggUpdatedByUnwind = {
    $unwind: {
      path: '$updated_by',
      preserveNullAndEmptyArrays: true,
    },
  };

  const aggUnwindColorDoneDetails = {
    $unwind: {
      path: '$color_done_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggUnwindIssueForColorDetails = {
    $unwind: {
      path: '$issue_for_color_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggMatch = {
    $match: {},
  };
  const orderItems = [
    {
      $lookup: {
        from: 'series_product_order_item_details',
        localField: 'order_item_id',
        foreignField: '_id',
        as: 'series_items',
      },
    },
    {
      $lookup: {
        from: 'decorative_order_item_details',
        localField: 'order_item_id',
        foreignField: '_id',
        as: 'decorative_items',
      },
    },
    {
      $addFields: {
        order_item_details: {
          $cond: {
            if: { $gt: [{ $size: '$series_items' }, 0] },
            then: { $arrayElemAt: ['$series_items', 0] },
            else: { $arrayElemAt: ['$decorative_items', 0] },
          },
        },
      },
    },
  ];
  const listAggregate = [
    aggLookupColorDoneDetails,
    aggUnwindColorDoneDetails,
    aggLookUpIssueForColorDetails,
    aggUnwindIssueForColorDetails,
    aggCreatedByLookup,
    aggCreatedByUnwind,
    aggUpdatedByLookup,
    aggUpdatedByUnwind,
    aggMatch,
    ...orderItems,
  ]; // aggregation pipiline
  const optimizedResult = await runConditionalHydratedPagination({
    model: color_damage_model,
    req,
    joinedFieldPrefixes: [
      'color_done_details.',
      'issue_for_color_details.',
      'created_by.',
      'updated_by.',
      'order_details.',
      'order_item_details.',
      'series_items.',
      'decorative_items.',
    ],
    hydratePipelineBuilder: (pageIds) => [
      {
        $match: {
          _id: { $in: pageIds },
        },
      },
      aggLookupColorDoneDetails,
      aggUnwindColorDoneDetails,
      aggLookUpIssueForColorDetails,
      aggUnwindIssueForColorDetails,
      aggCreatedByLookup,
      aggCreatedByUnwind,
      aggUpdatedByLookup,
      aggUpdatedByUnwind,
      ...orderItems,
    ],
    fallbackRunner: async ({
      pageNumber,
      pageLimit,
      sortBy: fallbackSortBy,
      sort: fallbackSort,
      matchQuery,
    }) => {
      aggMatch.$match = matchQuery;
      const aggSort = {
        $sort: {
          [fallbackSortBy]: fallbackSort === 'desc' ? -1 : 1,
        },
      };
      const aggSkip = {
        $skip: (pageNumber - 1) * pageLimit,
      };
      const aggLimit = {
        $limit: pageLimit,
      };

      const [data, totalDocument] = await Promise.all([
        color_damage_model
          .aggregate([...listAggregate, aggSort, aggSkip, aggLimit])
          .allowDiskUse(true),
        color_damage_model
          .aggregate([...listAggregate, { $count: 'totalCount' }])
          .allowDiskUse(true),
      ]);

      return {
        searchMiss: false,
        data,
        totalPages: Math.ceil((totalDocument?.[0]?.totalCount || 0) / pageLimit),
      };
    },
  });

  if (optimizedResult.searchMiss) {
    return res.status(404).json({
      statusCode: 404,
      status: false,
      data: {
        data: [],
      },
      message: 'Results Not Found',
    });
  }

  const response = new ApiResponse(
    StatusCodes.OK,
    'Color Damage Data Fetched Successfully',
    {
      data: optimizedResult.data,
      totalPages: optimizedResult.totalPages,
    }
  );
  return res.status(StatusCodes.OK).json(response);
});

export const add_color_damage = catchAsync(async (req, res) => {
  const userDetails = req.userDetails;
  const { id, damage_sheets } = req.query;
  const { issued_date } = req.body;
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    if (!id) {
      throw new ApiError('ID is missing', StatusCodes.NOT_FOUND);
    }
    if (!isValidObjectId(id)) {
      throw new ApiError('Invalid ID', StatusCodes.BAD_REQUEST);
    }

    if (!damage_sheets) {
      throw new ApiError('Damage Sheets are missing');
    }

    const color_done_details = await color_done_details_model
      .findById(id)
      .lean()
      .session();

    if (!color_done_details) {
      throw new ApiError(
        'Color done details not found.',
        StatusCodes.NOT_FOUND
      );
    }

    if (color_done_details?.available_details?.no_of_sheets === 0) {
      throw new ApiError('No available sheets found.', StatusCodes.NOT_FOUND);
    }

    const damage_sqm = Number(
      (
        (damage_sheets / color_done_details?.available_details?.no_of_sheets) *
        color_done_details?.available_details?.sqm
      )?.toFixed(3)
    );

    const damage_amount = Number(
      ((damage_sheets / color_done_details?.available_details?.no_of_sheets) *
        color_done_details?.available_details?.amount)?.toFixed(2)
    );

    const [maxSrNo] = await color_damage_model.aggregate([
      {
        $group: {
          _id: null,
          max_sr_no: {
            $max: '$sr_no',
          },
        },
      },
    ]);
    const [create_damage_result] = await color_damage_model.create(
      [
        {
          color_done_id: color_done_details?._id,
          no_of_sheets: damage_sheets,
          order_item_id: color_done_details?.order_item_id,
          sqm: damage_sqm,
          series_code: color_done_details?.series_code,
          product_type: color_done_details?.product_type,
          amount: damage_amount,
          sr_no: maxSrNo ? maxSrNo?.max_sr_no + 1 : 1,
          created_by: userDetails?._id,
          updated_by: userDetails?._id,
          issued_date: issued_date,
        },
      ],
      { session }
    );

    if (!create_damage_result) {
      throw new ApiError(
        'Failed to add damage details',
        StatusCodes.BAD_REQUEST
      );
    }

    const update_color_done_result = await color_done_details_model.updateOne(
      { _id: color_done_details?._id },
      {
        $inc: {
          'available_details.sqm': -damage_sqm,
          'available_details.no_of_sheets': -damage_sheets,
          'available_details.amount': -damage_amount,
        },
        $set: {
          updated_by: userDetails?._id,
          isEditable: false,
        },
      },
      { session }
    );

    if (update_color_done_result.matchedCount === 0) {
      throw new ApiError(
        'Color done details not found.',
        StatusCodes.BAD_REQUEST
      );
    }

    if (
      !update_color_done_result.acknowledged ||
      update_color_done_result.modifiedCount === 0
    ) {
      throw new ApiError(
        'Failed to update Color done details.',
        StatusCodes.BAD_REQUEST
      );
    }

    const response = new ApiResponse(
      StatusCodes.OK,
      'Color Item added to damage successfully.',
      create_damage_result
    );
    await session.commitTransaction();
    return res.status(StatusCodes.OK).json(response);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
});

export const revert_from_color_damage_to_color_done = catchAsync(
  async (req, res) => {
    const userDetails = req.userDetails;

    const { id } = req.params;
    const session = await mongoose.startSession();
    try {
      if (!id) {
        throw new ApiError('ID is missing', StatusCodes.NOT_FOUND);
      }
      if (!isValidObjectId(id)) {
        throw new ApiError('Invalid ID', StatusCodes.BAD_REQUEST);
      }

      session.startTransaction();

      const color_damage_details = await color_damage_model
        .findById(id)
        .lean()
        .session(session);
      if (!color_damage_details) {
        throw new ApiError(
          'Color Damage details not found',
          StatusCodes.NOT_FOUND
        );
      }

      const delete_damage_data_result = await color_damage_model.deleteOne(
        { _id: id },
        { session }
      );

      if (
        !delete_damage_data_result.acknowledged ||
        delete_damage_data_result.deletedCount === 0
      ) {
        throw new ApiError(
          'Failed to delete damage data',
          StatusCodes.BAD_REQUEST
        );
      }

      const update_color_done_item_result =
        await color_done_details_model.findOneAndUpdate(
          { _id: color_damage_details?.color_done_id },
          {
            $inc: {
              'available_details.no_of_sheets':
                color_damage_details.no_of_sheets,
              'available_details.sqm': color_damage_details.sqm,
              'available_details.amount': color_damage_details.amount,
            },
          },
          { session }
        );

      if (!update_color_done_item_result) {
        throw new ApiError(
          'Failed to update color done details',
          StatusCodes.BAD_REQUEST
        );
      }

      const is_item_editable = await color_done_details_model
        .findById(color_damage_details?.color_done_id)
        .lean()
        .session(session);

      if (
        is_item_editable?.no_of_sheets ===
        is_item_editable?.available_details?.no_of_sheets
      ) {
        await color_done_details_model.updateOne(
          { _id: is_item_editable?._id },
          {
            $set: {
              isEditable: true,
              updated_by: userDetails?._id,
            },
          },
          { session }
        );
      }

      const response = new ApiResponse(
        StatusCodes.OK,
        'Item Reverted Successfully'
      );
      await session.commitTransaction();
      return res.status(StatusCodes.OK).json(response);
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      await session.endSession();
    }
  }
);

export const download_excel_color_damage = catchAsync(async (req, res) => {
  const {
    page = 1,
    limit = 10,
    sortBy = 'updatedAt',
    sort = 'desc',
    search = '',
  } = req.query;
  const {
    string,
    boolean,
    numbers,
    arrayField = [],
  } = req?.body?.searchFields || {};
  const filter = req.body?.filter;

  let search_query = {};
  if (search != '' && req?.body?.searchFields) {
    const search_data = DynamicSearch(
      search,
      boolean,
      numbers,
      string,
      arrayField
    );
    if (search_data?.length == 0) {
      return res.status(404).json({
        statusCode: 404,
        status: false,
        data: {
          data: [],
        },
        message: 'Results Not Found',
      });
    }
    search_query = search_data;
  }

  const filterData = dynamic_filter(filter);

  const match_query = {
    ...filterData,
    ...search_query,
  };

  const aggLookupColorDoneDetails = {
    $lookup: {
      from: 'color_done_details',
      localField: 'color_done_id',
      foreignField: '_id',
      as: 'color_done_details',
    },
  };
  const aggLookUpIssueForColorDetails = {
    $lookup: {
      from: 'issue_for_colour_details_view',
      localField: 'color_done_details.issue_for_color_id',
      foreignField: '_id',
      as: 'issue_for_color_details',
    },
  };

  const aggCreatedByLookup = {
    $lookup: {
      from: 'users',
      localField: 'created_by',
      foreignField: '_id',
      pipeline: [
        {
          $project: {
            user_name: 1,
            user_type: 1,
            dept_name: 1,
            first_name: 1,
            last_name: 1,
            email_id: 1,
            mobile_no: 1,
          },
        },
      ],
      as: 'created_by',
    },
  };
  const aggUpdatedByLookup = {
    $lookup: {
      from: 'users',
      localField: 'updated_by',
      foreignField: '_id',
      pipeline: [
        {
          $project: {
            user_name: 1,
            user_type: 1,
            dept_name: 1,
            first_name: 1,
            last_name: 1,
            email_id: 1,
            mobile_no: 1,
          },
        },
      ],
      as: 'updated_by',
    },
  };
  const aggCreatedByUnwind = {
    $unwind: {
      path: '$created_by',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggUpdatedByUnwind = {
    $unwind: {
      path: '$updated_by',
      preserveNullAndEmptyArrays: true,
    },
  };

  const aggUnwindColorDoneDetails = {
    $unwind: {
      path: '$color_done_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggUnwindIssueForColorDetails = {
    $unwind: {
      path: '$issue_for_color_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggMatch = {
    $match: {
      ...match_query,
    },
  };
  const orderItems = [
    {
      $lookup: {
        from: 'series_product_order_item_details',
        localField: 'order_item_id',
        foreignField: '_id',
        as: 'series_items',
      },
    },
    {
      $lookup: {
        from: 'decorative_order_item_details',
        localField: 'order_item_id',
        foreignField: '_id',
        as: 'decorative_items',
      },
    },
    {
      $addFields: {
        order_item_details: {
          $cond: {
            if: { $gt: [{ $size: '$series_items' }, 0] },
            then: { $arrayElemAt: ['$series_items', 0] },
            else: { $arrayElemAt: ['$decorative_items', 0] },
          },
        },
      },
    },
  ];
  const aggSort = {
    $sort: {
      [sortBy]: sort === 'desc' ? -1 : 1,
    },
  };
  const aggSkip = {
    $skip: (parseInt(page) - 1) * parseInt(limit),
  };
  const aggLimit = {
    $limit: parseInt(limit),
  };

  const listAggregate = [
    aggLookupColorDoneDetails,
    aggUnwindColorDoneDetails,
    aggLookUpIssueForColorDetails,
    aggUnwindIssueForColorDetails,
    aggCreatedByLookup,
    aggCreatedByUnwind,
    aggUpdatedByLookup,
    aggUpdatedByUnwind,
    aggMatch,
    ...orderItems,
    // aggSort,
    // aggSkip,
    // aggLimit,
  ]; // aggregation pipiline

  const data = await color_damage_model.aggregate(listAggregate);
  await createFactoryColorDamageExcel(data, req, res);
});
