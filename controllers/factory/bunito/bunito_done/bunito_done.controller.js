import mongoose, { isValidObjectId } from 'mongoose';
import ApiResponse from '../../../../utils/ApiResponse.js';
import { StatusCodes } from '../../../../utils/constants.js';
import { dynamic_filter } from '../../../../utils/dymanicFilter.js';
import { DynamicSearch } from '../../../../utils/dynamicSearch/dynamic.js';
import catchAsync from '../../../../utils/errors/catchAsync.js';
import ApiError from '../../../../utils/errors/apiError.js';
import { issue_for_bunito_model } from '../../../../database/schema/factory/bunito/issue_for_bunito/issue_for_bunito.schema.js';
import { bunito_done_details_model } from '../../../../database/schema/factory/bunito/bunito_done/bunito_done.schema.js';
import bunito_history_model from '../../../../database/schema/factory/bunito/bunito_history/bunito.history.schema.js';
import { createFactoryBunitoHistoryExcel } from '../../../../config/downloadExcel/Logs/Factory/Bunito/BunitoHistory/index.js';
import { createFactoryBunitoDoneExcel } from '../../../../config/downloadExcel/Logs/Factory/Bunito/BunitoDone/index.js';
import { runConditionalHydratedPagination } from '../../../../utils/pagination/runConditionalHydratedPagination.js';

export const create_bunito = catchAsync(async (req, res) => {
  const userDetails = req.userDetails;
  const { bunito_done_details } = req.body;
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    if (!bunito_done_details) {
      throw new ApiError(
        'Bunito Done details not found.',
        StatusCodes.NOT_FOUND
      );
    }
    if (!isValidObjectId(bunito_done_details?.issue_for_bunito_id)) {
      throw new ApiError(
        'Invalid Issue for Bunito ID.',
        StatusCodes.BAD_REQUEST
      );
    }

    const issue_for_bunito_details = await issue_for_bunito_model
      .findById(bunito_done_details?.issue_for_bunito_id)
      .session(session)
      .lean();

    if (!issue_for_bunito_details) {
      throw new ApiError(
        'Issue for Bunito Details not found.',
        StatusCodes.NOT_FOUND
      );
    }

    const [max_sr_no] = await bunito_done_details_model.aggregate([
      {
        $group: {
          _id: null,
          max_sr_no: {
            $max: '$sr_no',
          },
        },
      },
    ]);
    const updated_bunito_done_details = {
      ...bunito_done_details,
      sr_no: max_sr_no ? max_sr_no?.max_sr_no + 1 : 1,
      pressing_details_id: issue_for_bunito_details?.pressing_details_id,
      product_type: bunito_done_details?.product_type || issue_for_bunito_details?.product_type || null,
      series_code: bunito_done_details?.series_code || issue_for_bunito_details?.series_code || null,
      created_by: userDetails?._id,
      updated_by: userDetails?._id,
    };

    const [create_bunito_result] = await bunito_done_details_model.create(
      [updated_bunito_done_details],
      { session }
    );

    if (!create_bunito_result) {
      throw new ApiError(
        'Failed to add bunito done data',
        StatusCodes.BAD_REQUEST
      );
    }

    const update_issue_for_bunito_details =
      await issue_for_bunito_model.updateOne(
        { _id: issue_for_bunito_details?._id },
        {
          $inc: {
            'available_details.no_of_sheets':
              -create_bunito_result?.no_of_sheets,
            'available_details.sqm': -create_bunito_result?.sqm,
            'available_details.amount': -create_bunito_result?.amount,
          },
          $set: {
            updated_by: userDetails?._id,
          },
        },
        { session }
      );

    if (update_issue_for_bunito_details?.matchedCount === 0) {
      throw new ApiError(
        'Issue for Bunito Details not found.',
        StatusCodes.NOT_FOUND
      );
    }

    if (
      !update_issue_for_bunito_details?.acknowledged ||
      update_issue_for_bunito_details?.modifiedCount === 0
    ) {
      throw new ApiError(
        'Failed to update issue for bunito details',
        StatusCodes.BAD_REQUEST
      );
    }
    const response = new ApiResponse(
      StatusCodes.CREATED,
      'Bunito Created Successfully',
      create_bunito_result
    );
    await session.commitTransaction();
    return res.status(StatusCodes.CREATED).json(response);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
});

export const update_bunito_done = catchAsync(async (req, res) => {
  const userDetails = req.userDetails;
  const { id } = req.params;
  const { bunito_details, is_damage } = req.body;
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    if (!id) {
      throw new ApiError('ID is missing.', StatusCodes.BAD_REQUEST);
    }
    if (!resizing_details) {
      throw new ApiError(
        'Bunito details are missing.',
        StatusCodes.BAD_REQUEST
      );
    }
    if (!isValidObjectId(id)) {
      throw new ApiError('Invalid ID.', StatusCodes.BAD_REQUEST);
    }
    const bunito_done_data = await plywood_resizing_done_details_model
      ?.findById(id)
      .lean();

    if (!bunito_done_data) {
      throw new ApiError('Bunito done data not found', StatusCodes.NOT_FOUND);
    }

    const update_bunito_done_result = [];
    const response = new ApiResponse(
      StatusCodes.OK,
      'Resizing Item Updated Successfully',
      update_bunito_done_result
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

export const listing_bunito_done = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, sortBy = 'updatedAt', sort = 'desc' } =
    req.query;
  const aggCommonMatch = {
    $match: {
      'available_details.no_of_sheets': { $gt: 0 },
    },
  };

  const aggLookUpIssuedDetails = {
    $lookup: {
      from: 'issue_for_bunito_details_view',
      localField: 'issue_for_bunito_id',
      foreignField: '_id',
      as: 'issue_for_bunito_details',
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

  const aggIssuedCncDetailsUnwind = {
    $unwind: {
      path: '$issue_for_bunito_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggMatch = {
    $match: {},
  };

  const orderItems = [
    {
      $addFields: {
        order_item_id: '$issue_for_bunito_details.order_item_id',
      },
    },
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
    aggCommonMatch,
    aggLookUpIssuedDetails,
    aggIssuedCncDetailsUnwind,
    aggCreatedByLookup,
    aggCreatedByUnwind,
    aggUpdatedByLookup,
    aggUpdatedByUnwind,
    aggMatch,
    ...orderItems,
  ]; // aggregation pipiline
  const optimizedResult = await runConditionalHydratedPagination({
    model: bunito_done_details_model,
    req,
    staticMatch: {
      'available_details.no_of_sheets': { $gt: 0 },
    },
    joinedFieldPrefixes: [
      'issue_for_bunito_details.',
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
      aggLookUpIssuedDetails,
      aggIssuedCncDetailsUnwind,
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
        bunito_done_details_model
          .aggregate([...listAggregate, aggSort, aggSkip, aggLimit])
          .allowDiskUse(true),
        bunito_done_details_model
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
    'Bunito Done Data Fetched Successfully',
    {
      data: optimizedResult.data,
      totalPages: optimizedResult.totalPages,
    }
  );
  return res.status(200).json(response);
});

export const fetch_single_bunito_done_item_with_issue_for_bunito_data =
  catchAsync(async (req, res) => {
    const { id } = req.params;
    if (!id) {
      throw new ApiError('ID is missing', StatusCodes.NOT_FOUND);
    }

    if (!isValidObjectId(id)) {
      throw new ApiError('Invalid ID', StatusCodes.BAD_REQUEST);
    }

    const pipeline = [
      {
        $match: {
          _id: mongoose.Types.ObjectId.createFromHexString(id),
        },
      },
      {
        $lookup: {
          from: 'issue_for_bunito_details_view',
          localField: 'issue_for_bunito_id',
          foreignField: '_id',
          as: 'issue_for_bunito_details',
        },
      },
      {
        $unwind: {
          path: '$issue_for_bunito_details',
          preserveNullAndEmptyArrays: true,
        },
      },
    ];

    const result = await bunito_done_details_model.aggregate(pipeline);

    return res
      .status(StatusCodes.OK)
      .json(
        new ApiResponse(
          StatusCodes.OK,
          'Bunito details fetched successfully',
          result
        )
      );
  });

export const revert_bunito_done_items = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userDetails = req.userDetails;
  if (!id) {
    throw new ApiError('ID is missing', StatusCodes.BAD_REQUEST);
  }
  if (!isValidObjectId(id)) {
    throw new ApiError('Invalid ID', StatusCodes.BAD_REQUEST);
  }
  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const bunito_done_data = await bunito_done_details_model
      .findById(id)
      .session(session)
      .lean();

    if (!bunito_done_data) {
      throw new ApiError('Bunito done data not found', StatusCodes.NOT_FOUND);
    }

    const delete_bunito_done_data_result =
      await bunito_done_details_model.deleteOne(
        { _id: bunito_done_data?._id },
        { session }
      );

    if (
      !delete_bunito_done_data_result?.acknowledged ||
      delete_bunito_done_data_result.deletedCount === 0
    ) {
      throw new ApiError(
        'Failed to delete bunito done details',
        StatusCodes.BAD_REQUEST
      );
    }
    const update_issue_for_bunito_update_result =
      await issue_for_bunito_model.updateOne(
        { _id: bunito_done_data?.issue_for_bunito_id },
        {
          $inc: {
            'available_details.sqm': bunito_done_data?.available_details?.sqm,
            'available_details.no_of_sheets':
              bunito_done_data?.available_details?.no_of_sheets,
            'available_details.amount':
              bunito_done_data?.available_details?.amount,
          },
          $set: {
            updated_by: userDetails?._id,
          },
        },
        { session }
      );

    if (update_issue_for_bunito_update_result?.matchedCount === 0) {
      throw new ApiError(
        'Issue for bunito details not found.',
        StatusCodes.NOT_FOUND
      );
    }
    if (
      !update_issue_for_bunito_update_result.acknowledged ||
      update_issue_for_bunito_update_result?.modifiedCount === 0
    ) {
      throw new ApiError(
        'Failed to update issue for bunito details',
        StatusCodes.BAD_REQUEST
      );
    }
    const response = new ApiResponse(
      StatusCodes.OK,
      'Bunito items Reverted Successfully',
      update_issue_for_bunito_update_result
    );
    await session.commitTransaction();
    return res.status(StatusCodes.OK).json(response);
  } catch (error) {
    await session?.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
});

export const listing_bunito_history = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, sortBy = 'updatedAt', sort = 'desc' } =
    req.query;

  const aggLookUpIssuedDetails = {
    $lookup: {
      from: 'issue_for_bunito_details_view',
      localField: 'issue_for_bunito_id',
      foreignField: '_id',
      as: 'issue_for_bunito_details',
    },
  };
  const aggLookUpDoneDetails = {
    $lookup: {
      from: 'bunito_done_details',
      localField: 'issued_item_id',
      foreignField: '_id',
      as: 'bunito_done_details',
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
  const aggIssuedCncDetailsUnwind = {
    $unwind: {
      path: '$issue_for_bunito_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggDoneDetailsUnwind = {
    $unwind: {
      path: '$bunito_done_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggMatch = {
    $match: {},
  };

  const orderItems = [{
    $lookup: {
      from: 'orders',
      localField: 'order_id',
      // localField: 'issue_for_polishing_details.order_item_id',
      foreignField: '_id',
      as: 'order_details',
    },
  },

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
      order_details: { $arrayElemAt: ['$order_details', 0] }
    },
  },
  ];
  const listAggregate = [
    aggLookUpDoneDetails,
    aggDoneDetailsUnwind,
    aggLookUpIssuedDetails,
    aggIssuedCncDetailsUnwind,
    aggCreatedByLookup,
    aggCreatedByUnwind,
    aggUpdatedByLookup,
    aggUpdatedByUnwind,
    aggMatch,
    ...orderItems,
  ]; // aggregation pipiline
  const optimizedResult = await runConditionalHydratedPagination({
    model: bunito_history_model,
    req,
    joinedFieldPrefixes: [
      'issue_for_bunito_details.',
      'bunito_done_details.',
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
      aggLookUpDoneDetails,
      aggDoneDetailsUnwind,
      aggLookUpIssuedDetails,
      aggIssuedCncDetailsUnwind,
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
        bunito_history_model
          .aggregate([...listAggregate, aggSort, aggSkip, aggLimit])
          .allowDiskUse(true),
        bunito_history_model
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
    'Bunito History Data Fetched Successfully',
    {
      data: optimizedResult.data,
      totalPages: optimizedResult.totalPages,
    }
  );
  return res.status(200).json(response);
});

// Download Bunito Done excel api
export const download_excel_bunito_done = catchAsync(async (req, res) => {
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

  // Aggregation stage
  const aggCommonMatch = {
    $match: {
      'available_details.no_of_sheets': { $gt: 0 },
    },
  };

  const aggLookUpIssuedDetails = {
    $lookup: {
      from: 'issue_for_bunito_details_view',
      localField: 'issue_for_bunito_id',
      foreignField: '_id',
      as: 'issue_for_bunito_details',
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

  const aggIssuedCncDetailsUnwind = {
    $unwind: {
      path: '$issue_for_bunito_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggLookupBunitoHistory = {
    $lookup: {
      from: 'bunito_history_details',
      let: { doneId: '$_id' },
      pipeline: [
        {
          $match: {
            $expr: {
              $eq: ['$issued_item_id', '$$doneId'],
            },
          },
        },
        { $sort: { updatedAt: -1, _id: -1 } },
        { $limit: 1 },
      ],
      as: 'bunito_history_details',
    },
  };
  const aggUnwindBunitoHistory = {
    $unwind: {
      path: '$bunito_history_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggMatch = {
    $match: {
      ...match_query,
    },
  };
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
    aggCommonMatch,
    aggLookUpIssuedDetails,
    aggIssuedCncDetailsUnwind,
    aggLookupBunitoHistory,
    aggUnwindBunitoHistory,
    aggCreatedByLookup,
    aggCreatedByUnwind,
    aggUpdatedByLookup,
    aggUpdatedByUnwind,
    aggMatch,
    // aggSort,
    // aggSkip,
    // aggLimit,
  ]; // aggregation pipiline

  const bunito_done_list =
    await bunito_done_details_model.aggregate(listAggregate).allowDiskUse(true);

  await createFactoryBunitoDoneExcel(bunito_done_list, req, res);
});

// Download Bunito history excel api
export const download_excel_bunito_history = catchAsync(async (req, res) => {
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

  // Aggregation stage
  // const aggCommonMatch = {
  //   $match: {
  //     'available_details.no_of_sheets': { $gt: 0 },
  //   },
  // };

  const aggLookUpIssuedDetails = {
    $lookup: {
      from: 'issue_for_bunito_details_view',
      localField: 'issue_for_bunito_id',
      foreignField: '_id',
      as: 'issue_for_bunito_details',
    },
  };

  const aggLookUpDoneDetails = {
    $lookup: {
      from: 'bunito_done_details',
      localField: 'issued_item_id',
      foreignField: '_id',
      as: 'bunito_done_details',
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
  const aggIssuedCncDetailsUnwind = {
    $unwind: {
      path: '$issue_for_bunito_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggDoneDetailsUnwind = {
    $unwind: {
      path: '$bunito_done_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggMatch = {
    $match: {
      ...match_query,
    },
  };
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
    // aggCommonMatch,
    aggLookUpDoneDetails,
    aggDoneDetailsUnwind,
    aggLookUpIssuedDetails,
    aggIssuedCncDetailsUnwind,
    aggCreatedByLookup,
    aggCreatedByUnwind,
    aggUpdatedByLookup,
    aggUpdatedByUnwind,
    aggMatch,
    // aggSort,
    // aggSkip,
    // aggLimit,
  ]; // aggregation pipiline

  const bunito_history_list =
    await bunito_history_model.aggregate(listAggregate).allowDiskUse(true);
  await createFactoryBunitoHistoryExcel(bunito_history_list, req, res);
});
